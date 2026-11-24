import { startApplication } from "./startup";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Missing #root element");
}

void startApplication(rootElement);
