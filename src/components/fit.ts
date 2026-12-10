"use client";

import { useEffect, useLayoutEffect, useState } from "react";

/** True on a laptop-width screen (Tailwind lg), where Home fits the screen instead of scrolling. */
export function useWide(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/**
 * How many rows of the list fit inside `box` without being cut off. Every row stays laid out (the ones that
 * don't fit are only made invisible), so measuring never changes the layout it measures.
 */
export function useFitCount(box: React.RefObject<HTMLElement | null>, on: boolean, count: number, rowSel = "ol > li"): number {
  const [fits, setFits] = useState(Infinity);
  useLayoutEffect(() => {
    const el = box.current;
    if (!on || !el) return;
    const measure = () => {
      const limit = el.getBoundingClientRect().bottom;
      const rows = [...el.querySelectorAll(`:scope > ${rowSel}`)] as HTMLElement[];
      let n = 0;
      for (const r of rows) {
        if (r.getBoundingClientRect().bottom > limit + 0.5) break;
        n++;
      }
      setFits(n);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [box, on, count, rowSel]);
  return on ? fits : Infinity;
}

/**
 * False while `el` is cut off by the box that clips it (the first parent with overflow hidden), so a card that
 * can't fit even at its smallest can hide instead of showing half.
 */
export function useFitsWhole(el: React.RefObject<HTMLElement | null>, on: boolean, dep: unknown): boolean {
  const [whole, setWhole] = useState(true);
  useLayoutEffect(() => {
    const node = el.current;
    if (!on || !node) return;
    let clip = node.parentElement;
    while (clip && getComputedStyle(clip).overflowY !== "hidden") clip = clip.parentElement;
    if (!clip) return;
    const box = clip;
    const measure = () => setWhole(node.getBoundingClientRect().bottom <= box.getBoundingClientRect().bottom + 0.5);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(node);
    // Pushed down by a card above it, the card keeps its size but the space it sits in shrinks.
    if (node.parentElement) ro.observe(node.parentElement);
    return () => ro.disconnect();
  }, [el, on, dep]);
  return on ? whole : true;
}
