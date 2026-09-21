import { startApplication } from "./startup";
import { initTheme } from "./ui/theme";
import "./styles/base.css";

const rootElement = document.getElementById("root");

if (rootElement === null) {
  throw new Error("Missing #root element");
}

initTheme();
void startApplication(rootElement);
