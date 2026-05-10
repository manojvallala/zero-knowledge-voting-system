// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import "@openzeppelin/contracts/governance/TimelockController.sol";

/**
 * @title GovernanceWrapper
 * @notice This contract exists solely to ensure Hardhat compiles the 
 *         OpenZeppelin TimelockController for the deployment scripts.
 */
contract GovernanceWrapper {}
