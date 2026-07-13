import { mountApplication } from "./bootstrap";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Missing #root element");
}

mountApplication(rootElement);
