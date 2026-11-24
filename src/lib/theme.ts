/** Light, dark, or follow the phone. Kept per device, applied before the first paint by THEME_SCRIPT. */
export type Theme = "system" | "light" | "dark";

const KEY = "planner:theme";
const CANVAS = { light: "#f9fbfd", dark: "#0f1216" };

export function getTheme(): Theme {
  try {
    const t = localStorage.getItem(KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

export function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // ignore
  }
  const root = document.documentElement;
  if (theme === "system") root.removeAttribute("data-theme");
  else root.dataset.theme = theme;
  // The status bar takes its colour from the first theme-color tag, so a chosen theme puts its own in front.
  document.getElementById("theme-color-forced")?.remove();
  if (theme !== "system") {
    const meta = document.createElement("meta");
    meta.id = "theme-color-forced";
    meta.name = "theme-color";
    meta.content = CANVAS[theme];
    document.head.prepend(meta);
  }
}

/** Runs inline in <head> so the page never flashes the wrong theme. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("${KEY}");if(t==="light"||t==="dark"){document.documentElement.dataset.theme=t;var m=document.createElement("meta");m.id="theme-color-forced";m.name="theme-color";m.content=t==="dark"?"${CANVAS.dark}":"${CANVAS.light}";document.head.prepend(m)}}catch(e){}`;
