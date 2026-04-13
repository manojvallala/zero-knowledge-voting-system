import React       from "react";
import ReactDOM    from "react-dom/client";
import { Buffer }  from "buffer";
import process     from "process";
import App         from "./App.jsx";
import "./index.css";

if (!globalThis.Buffer) {
  globalThis.Buffer = Buffer;
}

if (!globalThis.process) {
  globalThis.process = process;
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
