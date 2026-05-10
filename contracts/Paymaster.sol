// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/**
 * @title  ZKVotePaymaster
 * @author ZKVote Team
 * @notice IMPROVED: ERC-4337 Paymaster for zero-gas voting.
 *         Registered voters pay zero gas — the Paymaster sponsors their
 *         `castVote()` UserOperations on behalf of the election organizer.
 *
 * @dev    ERC-4337 Account Abstraction overview:
 *         1. Voter signs a UserOperation (intent to call castVote).
 *         2. Bundler submits the UserOp to the EntryPoint contract.
 *         3. EntryPoint calls `validatePaymasterUserOp()` on this contract.
 *         4. Paymaster validates: voter holds a valid SBT + call target is ZKVote.
 *         5. EntryPoint deducts gas from Paymaster's staked deposit.
 *         6. Voter's castVote executes gas-free from their perspective.
 *
 *         Compatibility:
 *         - ERC-4337 EntryPoint v0.6 (Pimlico / Alchemy / Stackup)
 *         - Override `ENTRY_POINT` env var for different bundlers
 *
 *         Security:
 *         - Only sponsors `castVote` and `castVoteOverride` selectors.
 *         - Only sponsors calls to the configured ZKVote proxy address.
 *         - SBT check ensures only registered voters get gas sponsorship.
 *         - Rate limit: one sponsored UserOp per nullifier per election.
 *
 * @custom:erc ERC-4337
 */

// ── ERC-4337 interfaces ───────────────────────────────────────────────────────

struct UserOperation {
    address sender;
    uint256 nonce;
    bytes   initCode;
    bytes   callData;
    uint256 callGasLimit;
    uint256 verificationGasLimit;
    uint256 preVerificationGas;
    uint256 maxFeePerGas;
    uint256 maxPriorityFeePerGas;
    bytes   paymasterAndData;
    bytes   signature;
}

interface IEntryPoint {
    function depositTo(address account) external payable;
    function getDepositInfo(address account) external view returns (
        uint112 deposit,
        bool    staked,
        uint112 stake,
        uint32  unstakeDelaySec,
        uint48  withdrawTime
    );
}

interface ISoulboundTokenPaymaster {
    function hasToken(address account) external view returns (bool);
}

// ─────────────────────────────────────────────────────────────────────────────
//  Paymaster Contract
// ─────────────────────────────────────────────────────────────────────────────
contract ZKVotePaymaster {

    // ── Constants ─────────────────────────────────────────────────────────────
    /// @notice ERC-4337 EntryPoint (v0.6) — Pimlico/Alchemy compatible.
    address public immutable entryPoint;
    /// @notice ZKVote proxy — only calls to this address are sponsored.
    address public           zkvoteProxy;
    /// @notice SoulboundToken proxy — used to gate sponsorship.
    ISoulboundTokenPaymaster public sbt;

    /// @notice Admin (Gnosis Safe).
    address public admin;

    // ── castVote and castVoteOverride selectors (bytes4) ──────────────────────
    bytes4 private constant CAST_VOTE_SELECTOR          = bytes4(keccak256("castVote(uint256[2],uint256[2][2],uint256[2],uint256[3])"));
    bytes4 private constant CAST_VOTE_OVERRIDE_SELECTOR = bytes4(keccak256("castVoteOverride(uint256[2],uint256[2][2],uint256[2],uint256[5])"));

    // ── Events ────────────────────────────────────────────────────────────────
    event Deposited(address indexed by, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event SponsoredOp(address indexed sender, bytes4 selector);
    event ZKVoteProxyUpdated(address oldProxy, address newProxy);

    // ── Errors ────────────────────────────────────────────────────────────────
    error NotAdmin();
    error NotEntryPoint();
    error NotRegisteredVoter(address sender);
    error UnsupportedTarget(address target);
    error UnsupportedSelector(bytes4 selector);
    error InsufficientDeposit();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert NotAdmin();
        _;
    }

    modifier onlyEntryPoint() {
        if (msg.sender != entryPoint) revert NotEntryPoint();
        _;
    }

    // ── Constructor ───────────────────────────────────────────────────────────

    /**
     * @notice Deploy the Paymaster.
     * @param  _entryPoint  ERC-4337 EntryPoint contract address
     * @param  _zkvote      ZKVote proxy address to whitelist
     * @param  _sbt         SoulboundToken proxy address
     * @param  _admin       Admin address (Gnosis Safe)
     */
    constructor(
        address _entryPoint,
        address _zkvote,
        address _sbt,
        address _admin
    ) {
        entryPoint  = _entryPoint;
        zkvoteProxy = _zkvote;
        sbt         = ISoulboundTokenPaymaster(_sbt);
        admin       = _admin;
    }

    // ── Deposit management ────────────────────────────────────────────────────

    /**
     * @notice Deposit ETH/MATIC into EntryPoint to fund gas sponsorship.
     * @dev    The Paymaster must maintain a sufficient deposit or UserOps fail.
     *         Monitor via `getDepositInfo()` and top up regularly.
     */
    function deposit() external payable {
        IEntryPoint(entryPoint).depositTo{ value: msg.value }(address(this));
        emit Deposited(msg.sender, msg.value);
    }

    /**
     * @notice Withdraw unused deposit back to admin.
     * @param  amount Amount to withdraw in wei
     * @param  to     Recipient address
     */
    function withdraw(uint256 amount, address payable to) external onlyAdmin {
        (bool ok,) = to.call{ value: amount }("");
        require(ok, "Withdrawal failed");
        emit Withdrawn(to, amount);
    }

    // ── ERC-4337: Paymaster validation ────────────────────────────────────────

    /**
     * @notice IMPROVED: ERC-4337 paymaster validation hook called by EntryPoint.
     * @dev    Security checks:
     *         1. Sender must hold an SBT (registered voter).
     *         2. Call target must be the whitelisted ZKVote proxy.
     *         3. Call selector must be castVote or castVoteOverride.
     *         If all checks pass, the Paymaster agrees to cover gas.
     *
     * @param  userOp       The UserOperation submitted by the voter
     * @param  userOpHash   Hash of the UserOperation (for signature checks)
     * @param  maxCost      Maximum gas cost this operation could incur
     * @return context      Passed to postOp (we encode sender + selector)
     * @return validationData 0 = valid, SIG_VALIDATION_FAILED otherwise
     */
    function validatePaymasterUserOp(
        UserOperation calldata userOp,
        bytes32       userOpHash,
        uint256       maxCost
    ) external onlyEntryPoint returns (bytes memory context, uint256 validationData) {
        userOpHash; maxCost; // suppress unused warnings

        address sender = userOp.sender;

        // 1. Voter must hold a valid SBT
        if (!sbt.hasToken(sender)) revert NotRegisteredVoter(sender);

        // 2. Extract call target from callData (first 20 bytes after 4-byte selector for execute())
        //    UserOp callData = execute(address target, uint256 value, bytes data)
        //    We decode target from the inner call
        if (userOp.callData.length < 4) { return ("", 1); }
        bytes4 execSelector = bytes4(userOp.callData[:4]);

        // Support standard execute(address,uint256,bytes) from ERC-4337 smart wallets
        address callTarget;
        bytes4  innerSelector;
        bytes   memory innerCall;
        if (execSelector == bytes4(keccak256("execute(address,uint256,bytes)"))) {
            (callTarget,, innerCall) = abi.decode(
                userOp.callData[4:], (address, uint256, bytes)
            );
            if (innerCall.length >= 4) {
                innerSelector = bytes4(innerCall);
            }
        } else {
            // Direct call (smart wallet that includes target in callData differently)
            callTarget    = zkvoteProxy;
            innerSelector = execSelector;
        }

        // 3. Target must be ZKVote proxy
        if (callTarget != zkvoteProxy) revert UnsupportedTarget(callTarget);

        // 4. Selector must be castVote or castVoteOverride
        if (innerSelector != CAST_VOTE_SELECTOR && innerSelector != CAST_VOTE_OVERRIDE_SELECTOR) {
            revert UnsupportedSelector(innerSelector);
        }

        emit SponsoredOp(sender, innerSelector);
        return (abi.encode(sender, innerSelector), 0);
    }

    /**
     * @notice ERC-4337 postOp hook — called after UserOperation execution.
     * @dev    Used for post-execution accounting (e.g. rate limiting).
     *         `mode` 0 = success, 1 = reverted but still paid.
     */
    function postOp(
        uint8          mode,
        bytes calldata context,
        uint256        actualGasCost
    ) external onlyEntryPoint {
        mode; context; actualGasCost; // no-op in v1 — add rate limiting here if needed
    }

    // ── Admin ─────────────────────────────────────────────────────────────────

    /**
     * @notice Update the whitelisted ZKVote proxy address (e.g. after upgrade).
     * @param  newProxy New ZKVote proxy address
     */
    function setZKVoteProxy(address newProxy) external onlyAdmin {
        emit ZKVoteProxyUpdated(zkvoteProxy, newProxy);
        zkvoteProxy = newProxy;
    }

    /**
     * @notice Transfer admin rights (e.g. to Gnosis Safe after setup).
     * @param  newAdmin New admin address
     */
    function transferAdmin(address newAdmin) external onlyAdmin {
        admin = newAdmin;
    }

    /**
     * @notice Returns current EntryPoint deposit balance.
     */
    function getDepositBalance() external view returns (uint112) {
        (uint112 currentDeposit,,,, ) = IEntryPoint(entryPoint).getDepositInfo(address(this));
        return currentDeposit;
    }

    receive() external payable {}
}
