import "../../system/tokens.css";
import { mount } from "svelte";
import Shell from "./Shell.svelte";
import { boot } from "./host.svelte";

mount(Shell, { target: document.getElementById("app")! });
boot();
