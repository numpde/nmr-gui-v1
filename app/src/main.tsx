import { startApplication } from "./startup";
import "./styles/base.css";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Missing #root element");
}

void startApplication(rootElement);
