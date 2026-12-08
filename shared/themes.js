/*
 * Design tokens for the on-air graphics. A theme is plain JSON, so it can be edited live in
 * the Design studio, saved as a preset, exported and imported. normalize() fills in anything
 * missing and clamps every value, so a half-finished or hand-edited theme can't break air.
 * Works in Node (require) and in the browser (window.CricketThemes).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CricketThemes = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const FONTS = ["Barlow Condensed", "Bebas Neue", "Source Sans 3", "Segoe UI", "Arial", "Georgia"];
  const SKINS = [
    { id: "strip", name: "Broadcast strip", note: "Full-width bar along the bottom, like TV coverage" },
    { id: "corner", name: "Corner box", note: "Compact box in a corner; leaves the picture clear" },
    { id: "ribbon", name: "Floating ribbon", note: "Slim centred capsule with team colours" },
  ];

  const DEFAULT = {
    name: "ASL Blue",
    skin: "strip",
    position: { v: "bottom", h: "center", x: 64, y: 40 },
    scale: 1,
    colors: {
      panel: "#0B1E3F", panel2: "#0B4EA2", text: "#FFFFFF", muted: "#B9C7DD",
      accent: "#4DB848", accent2: "#8DC73F", highlight: "#FFD23F",
      four: "#1E88E5", six: "#7C4DFF", wicket: "#E53935", extra: "#5C6B80", dot: "#24344F",
      tickerBg: "#0B4EA2", tickerText: "#FFFFFF",
    },
    useTeamColors: true,
    fonts: { display: "Barlow Condensed", body: "Source Sans 3" },
    radius: 10,
    opacity: 0.96,
    shadow: 0.45,
    uppercase: true,
    animation: { style: "slide", speed: 1 },
    flash: {
      four: true, six: true, wicket: true, freeHit: true, milestone: true,
      fourText: "FOUR", sixText: "SIX", wicketText: "WICKET", freeHitText: "FREE HIT",
      milestones: [25, 50, 100], durationMs: 3200,
    },
    show: { logos: true, thisOver: true, bowler: true, crr: true, rrr: true, projected: false, partnership: false, matchTitle: true },
    brand: { on: true, logo: "/assets/asl-cricket/brand/Abacus-logo.png", plate: true, title: "ASL 2027", subtitle: "Abacus Super League", corner: "top-right" },
    background: "",
    customCss: "",
  };

  const preset = (name, patch) => merge(clone(DEFAULT), Object.assign({ name }, patch));

  const PRESETS = [
    clone(DEFAULT),
    preset("Night Final", {
      skin: "corner",
      position: { v: "top", h: "left", x: 56, y: 44 },
      colors: { panel: "#0E0F14", panel2: "#1C1F2A", text: "#FFFFFF", muted: "#A9AFBF", accent: "#F5B700", accent2: "#FFD54F", highlight: "#F5B700", tickerBg: "#14161E", tickerText: "#F5B700" },
      fonts: { display: "Bebas Neue", body: "Source Sans 3" },
      useTeamColors: false,
      radius: 4,
    }),
    preset("Clean Light", {
      skin: "ribbon",
      colors: { panel: "#FFFFFF", panel2: "#EEF3FA", text: "#0B1E3F", muted: "#55657F", accent: "#0B4EA2", accent2: "#4DB848", highlight: "#0B4EA2", dot: "#D6DEEA", extra: "#8A96A8", tickerBg: "#FFFFFF", tickerText: "#0B1E3F" },
      radius: 999,
      shadow: 0.25,
    }),
    preset("Pitch Green", {
      skin: "strip",
      colors: { panel: "#0F2A1A", panel2: "#2F9A44", text: "#FFFFFF", muted: "#BFD8C5", accent: "#8DC73F", accent2: "#4DB848", highlight: "#FFE066", tickerBg: "#2F9A44", tickerText: "#FFFFFF" },
      radius: 0,
      uppercase: true,
    }),
  ];

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }
  function merge(target, src) {
    for (const k of Object.keys(src || {})) {
      const v = src[k];
      if (v && typeof v === "object" && !Array.isArray(v) && target[k] && typeof target[k] === "object" && !Array.isArray(target[k])) merge(target[k], v);
      else target[k] = v;
    }
    return target;
  }

  const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const SAFE_NAME = /^[\w .,'&()\-]{0,60}$/;
  const num = (v, lo, hi, d) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const str = (v, max, d = "") => (typeof v === "string" ? v.slice(0, max) : d);
  const oneOf = (v, list, d) => (list.includes(v) ? v : d);
  const url = (v) => {
    const s = str(v, 500);
    return /^(\/assets\/|\/bundles\/|https:\/\/|data:image\/)/.test(s) || s === "" ? s : "";
  };

  /** Fills gaps from DEFAULT and clamps every value into a safe range. */
  function normalize(input) {
    const t = merge(clone(DEFAULT), input && typeof input === "object" ? clone(input) : {});
    const d = DEFAULT;
    const out = {
      name: SAFE_NAME.test(t.name) ? t.name : d.name,
      skin: oneOf(t.skin, SKINS.map((s) => s.id), d.skin),
      position: {
        v: oneOf(t.position.v, ["top", "bottom"], d.position.v),
        h: oneOf(t.position.h, ["left", "center", "right"], d.position.h),
        x: num(t.position.x, 0, 600, d.position.x),
        y: num(t.position.y, 0, 400, d.position.y),
      },
      scale: num(t.scale, 0.5, 2, 1),
      colors: {},
      useTeamColors: !!t.useTeamColors,
      fonts: {
        display: SAFE_NAME.test(t.fonts.display) && t.fonts.display ? t.fonts.display : d.fonts.display,
        body: SAFE_NAME.test(t.fonts.body) && t.fonts.body ? t.fonts.body : d.fonts.body,
      },
      radius: num(t.radius, 0, 999, d.radius),
      opacity: num(t.opacity, 0.3, 1, d.opacity),
      shadow: num(t.shadow, 0, 1, d.shadow),
      uppercase: !!t.uppercase,
      animation: { style: oneOf(t.animation.style, ["slide", "fade", "pop", "none"], "slide"), speed: num(t.animation.speed, 0.25, 3, 1) },
      flash: {},
      show: {},
      brand: {
        on: !!t.brand.on,
        logo: url(t.brand.logo),
        plate: !!t.brand.plate,
        title: str(t.brand.title, 40),
        subtitle: str(t.brand.subtitle, 60),
        corner: oneOf(t.brand.corner, ["top-left", "top-right", "bottom-left", "bottom-right"], "top-right"),
      },
      background: url(t.background),
      customCss: str(t.customCss, 20000),
    };
    for (const k of Object.keys(d.colors)) out.colors[k] = HEX.test(t.colors[k]) ? t.colors[k] : d.colors[k];
    for (const k of Object.keys(d.show)) out.show[k] = !!t.show[k];
    for (const k of ["four", "six", "wicket", "freeHit", "milestone"]) out.flash[k] = !!t.flash[k];
    for (const k of ["fourText", "sixText", "wicketText", "freeHitText"]) out.flash[k] = str(t.flash[k], 24, d.flash[k]) || d.flash[k];
    out.flash.milestones = (Array.isArray(t.flash.milestones) ? t.flash.milestones : d.flash.milestones)
      .map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 300).slice(0, 6).sort((a, b) => a - b);
    out.flash.durationMs = num(t.flash.durationMs, 1000, 10000, d.flash.durationMs);
    return out;
  }

  return { DEFAULT, PRESETS, SKINS, FONTS, normalize, clone, merge, HEX };
});
