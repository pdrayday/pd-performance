import React, { useState, useEffect, useRef } from "react";
import {
  User, Dumbbell, Utensils, CheckSquare, MessageCircle, Lock, Unlock,
  Play, Plus, Trash2, ChevronRight, Flame, Sparkles, CreditCard, Users,
  RefreshCw, Check, X, Video, Settings, Camera, Heart, ImagePlus, Scale, Bell, CalendarDays,
  Sun, Moon, Link2, Download, Menu, ClipboardList, Pencil, Send, ChevronUp, ChevronDown, RotateCcw, GripVertical, ZoomIn, ZoomOut, ChevronLeft, Mic, Globe,
  ArrowUpRight, Smartphone, Calculator, Pin, PinOff, ImageDown, ArrowUp, ArrowUpDown
} from "lucide-react";
import { jsPDF } from "jspdf";

/* ---------- design tokens (CSS variables — themed dark/light) ---------- */
const INK = "var(--ink)";
const SURFACE = "var(--surface)";
const SURFACE2 = "var(--surface2)";
const LINE = "var(--line)";
const PAPER = "var(--paper)";
const RED = "var(--red)";
const SATIN = "var(--satin)"; /* coral satin fill for buttons, badges and active states */
const MUTED = "var(--muted)";

const fontDisplay = { fontFamily: "'Oswald', sans-serif", fontWeight: 600 };
const fontBody = { fontFamily: "'Inter', sans-serif" };
const fontMono = { fontFamily: "'IBM Plex Mono', monospace" };

/* ---------- storage helpers (host storage when available, localStorage on the web) ---------- */
/* personal spaces: when a client signs in with their PIN, their data lives under its own
   namespace — nobody else on the device sees it, and they can't see anyone else's. */
const STORAGE_NS = (() => { try { return localStorage.getItem("pt-web:ns") || ""; } catch { return ""; } })();
const nsKey = (k, shared) => (shared ? k : `${STORAGE_NS}${k}`);
const sget = async (k, shared = false) => {
  try {
    if (typeof window !== "undefined" && window.storage?.get) {
      const r = await window.storage.get(nsKey(k, shared), shared);
      return r ? JSON.parse(r.value) : null;
    }
    const v = localStorage.getItem(`pt-web:${nsKey(k, shared)}`);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
};
const sset = async (k, v, shared = false) => {
  try {
    if (typeof window !== "undefined" && window.storage?.set) {
      await window.storage.set(nsKey(k, shared), JSON.stringify(v), shared);
    } else {
      localStorage.setItem(`pt-web:${nsKey(k, shared)}`, JSON.stringify(v));
    }
  } catch (e) {
    console.error("storage error", e);
  }
};

/* ---------- accountability tracking window ----------
   Lets someone start their percentages fresh from a chosen date (new client
   starting mid-week/month) and skip stretches that shouldn't count (sick week,
   travel). Check-offs are never deleted — days outside the window just stop
   counting. Applies to Training, Fuel and Commitment percentages alike. */
const ACCT_KEY = "pt:acct-window";
let acctWin = { start: null, skips: [] };
const acctListeners = new Set();
const setAcctWindow = (v) => {
  acctWin = { start: v.start || null, skips: v.skips || [] };
  sset(ACCT_KEY, acctWin);
  acctListeners.forEach((f) => f(acctWin));
};
sget(ACCT_KEY).then((v) => {
  if (v) { acctWin = { start: v.start || null, skips: v.skips || [] }; acctListeners.forEach((f) => f(acctWin)); }
});
function useAcctWindow() {
  const [w, setW] = useState(acctWin);
  useEffect(() => { acctListeners.add(setW); setW(acctWin); return () => acctListeners.delete(setW); }, []);
  return w;
}
/* calendar-day keys in the user's own time zone (toISOString is UTC — after 4pm Pacific that's already tomorrow) */
const localKey = (d) => { const x = d instanceof Date ? d : new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
const acctKey = (d) => localKey(d);
const dayCounts = (d, w = acctWin) => {
  const k = acctKey(d);
  if (w.start && k < w.start) return false;
  return !(w.skips || []).some((r) => k >= r.from && k <= r.to);
};
const fmtShort = (k) => new Date(`${k}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

/* ---------- late logging: check things off up to a week after the fact ---------- */
const LATE_DAYS = 7;
const logChoices = () => [...Array(LATE_DAYS + 1)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return { k: acctKey(d), d, i }; });
const canLogDay = (k) => logChoices().some((o) => o.k === k);

/* ---------- editable workouts: per-day overrides on top of whichever split is active ----------
   Stored per person. `base` fingerprints the original day, so if the coach updates a
   program the old personal edit stops applying instead of hiding the new version. */
const SPLIT_EDITS_KEY = "pt:split-edits";
let splitEdits = {};
const splitEditListeners = new Set();
const setSplitEdits = (v) => { splitEdits = v || {}; sset(SPLIT_EDITS_KEY, splitEdits); splitEditListeners.forEach((f) => f(splitEdits)); };
sget(SPLIT_EDITS_KEY).then((v) => { if (v) { splitEdits = v; splitEditListeners.forEach((f) => f(splitEdits)); } });
function useSplitEdits() {
  const [e, setE] = useState(splitEdits);
  useEffect(() => { splitEditListeners.add(setE); setE(splitEdits); return () => splitEditListeners.delete(setE); }, []);
  return e;
}
const daySig = (d) => JSON.stringify([d.focus || "", (d.exercises || []).map((x) => x.name)]);
function applySplitEdits(days, isCustom) {
  const bucket = splitEdits[isCustom ? "custom" : "coach"] || {};
  const edited = (days || []).map((d) => {
    const e = bucket[d.day];
    if (!e || e.base !== daySig(d)) return { ...d, src: d.day };
    return { ...d, focus: e.focus || d.focus, exercises: e.exercises || [], edited: true, src: d.day };
  });
  const names = edited.map((d) => d.day);
  const order = bucket.__order;
  const ok = Array.isArray(order) && order.length === names.length && names.every((n) => order.includes(n));
  if (!ok) return edited;
  /* each weekday slot shows the workout that was dragged onto it */
  return names.map((slot, i) => {
    const c = edited.find((x) => x.day === order[i]);
    return { ...c, day: slot, src: c.src, moved: order[i] !== slot };
  });
}
/* superset links: `ss: true` = "back to back with the next exercise". Older plans only say
   "superset with …" in the note, so those pairs get converted once. */
function ssFlags(list) {
  const arr = (list || []).map((x) => ({ ...x }));
  if (arr.some((x) => typeof x.ss === "boolean")) {
    arr.forEach((x, i) => { x.ss = !!x.ss && i < arr.length - 1; });
    return arr;
  }
  const isSS = (x) => (x?.note || "").toLowerCase().includes("superset with");
  for (let i = 0; i < arr.length; i++) {
    arr[i].ss = false;
    if (isSS(arr[i]) && isSS(arr[i + 1])) { arr[i].ss = true; arr[i + 1].ss = false; i++; }
  }
  return arr;
}
/* exercises → blocks (a single exercise, or a whole superset chain) and back */
function exerciseGroups(list) {
  const arr = ssFlags(list);
  const groups = [];
  for (let i = 0; i < arr.length; i++) {
    const g = [arr[i]];
    let j = i;
    while (arr[j].ss && j + 1 < arr.length) { g.push(arr[j + 1]); j++; }
    groups.push(g);
    i = j;
  }
  return groups;
}
const flattenGroups = (groups) => groups.flatMap((g) => g.map((x, k) => ({ ...x, ss: k < g.length - 1 })));
const moveItem = (arr, from, to) => { const a = [...arr]; const [x] = a.splice(from, 1); a.splice(to, 0, x); return a; };
const swapItems = (arr, i, j) => { const a = [...arr]; [a[i], a[j]] = [a[j], a[i]]; return a; };

/* ---------- editable cardio & abs (or remove the section entirely) ---------- */
const CA_KEY = "pt:cardio-abs";
const CA_DEFAULT = {
  hidden: false,
  items: [
    { id: "Cardio · Warm-up", title: "Warm-up cardio — every workout", desc: "1 mile chill run or 15 min on the stair stepper at the beginning of every session.", skipLeg: false, at: "start" },
    { id: "Abs · Core work", title: "Abs — every day except leg days", desc: "Hit core at the end of every session except Monday and Thursday (leg days). Pick any 2–3: hanging knee raises, cable crunches, planks, ab-wheel — 3 sets each.", skipLeg: true, at: "end" },
  ],
};
let cardioAbs = CA_DEFAULT;
const caListeners = new Set();
const setCardioAbs = (v) => { cardioAbs = v || CA_DEFAULT; sset(CA_KEY, cardioAbs); caListeners.forEach((f) => f(cardioAbs)); };
sget(CA_KEY).then((v) => { if (v && Array.isArray(v.items)) { cardioAbs = v; caListeners.forEach((f) => f(cardioAbs)); } });
function useCardioAbs() {
  const [v, setV] = useState(cardioAbs);
  useEffect(() => { caListeners.add(setV); setV(cardioAbs); return () => caListeners.delete(setV); }, []);
  return v;
}
const itemLabel = (id, weekday) => {
  const ca = (cardioAbs.items || []).find((x) => x.id === id);
  return ca ? ca.title : id.replace(`${weekday} · `, "");
};

/* ---------- hold-and-drag lists (touch + mouse) ----------
   Hold about a third of a second, then drag. "insert" reorders; "swap" trades two items. */
function DragList({ items, keyOf, render, onMove, mode = "insert", canDrag, handle = false, gap = 8, style }) {
  const refs = useRef([]);
  const st = useRef(null);
  const [drag, setDrag] = useState(null);
  const stop = () => {
    const s = st.current;
    if (!s) return;
    clearTimeout(s.timer);
    cancelAnimationFrame(s.raf);
    s.off && s.off();
    document.body.style.userSelect = "";
    document.body.style.webkitUserSelect = "";
    st.current = null;
  };
  useEffect(() => stop, []);
  const update = () => {
    const s = st.current;
    if (!s || !s.active) return;
    const pageY = s.y + window.scrollY;
    const dy = pageY - (s.y0 + s.scroll0);
    const r = s.rects;
    let to = s.i;
    if (mode === "swap") {
      const hit = r.findIndex((q) => pageY >= q.top && pageY <= q.top + q.h);
      to = hit >= 0 && (!canDrag || canDrag(items[hit])) ? hit : s.i;
    } else {
      const center = r[s.i].top + dy + r[s.i].h / 2;
      for (let k = 0; k < r.length; k++) {
        if (k === s.i) continue;
        const mid = r[k].top + r[k].h / 2;
        if (k < s.i && center < mid) to = Math.min(to, k);
        if (k > s.i && center > mid) to = Math.max(to, k);
      }
    }
    s.to = to;
    setDrag((d) => (d && d.dy === dy && d.to === to ? d : { from: s.i, dy, to, pitch: s.pitch }));
  };
  const activate = () => {
    const s = st.current;
    if (!s || s.active) return;
    s.active = true;
    s.scroll0 = window.scrollY;
    s.rects = items.map((_, k) => {
      const el = refs.current[k];
      const b = el ? el.getBoundingClientRect() : { top: 0, height: 0 };
      return { top: b.top + window.scrollY, h: b.height };
    });
    const nxt = s.rects[s.i + 1];
    s.pitch = nxt ? nxt.top - s.rects[s.i].top : s.rects[s.i].h + gap;
    s.to = s.i;
    try { navigator.vibrate && navigator.vibrate(12); } catch (e) {}
    document.body.style.userSelect = "none";
    document.body.style.webkitUserSelect = "none";
    try { window.getSelection && window.getSelection().removeAllRanges(); } catch (e) {}
    setDrag({ from: s.i, dy: 0, to: s.i, pitch: s.pitch });
    const tick = () => {
      const t = st.current;
      if (!t || !t.active) return;
      const vh = window.innerHeight;
      if (t.y < 80) window.scrollBy(0, -Math.ceil((80 - t.y) / 5));
      else if (t.y > vh - 130) window.scrollBy(0, Math.ceil((t.y - (vh - 130)) / 5));
      update();
      t.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  };
  const finish = () => {
    const s = st.current;
    const wasActive = s && s.active;
    const from = s ? s.i : 0;
    const to = s ? s.to : 0;
    stop();
    if (!wasActive) return;
    /* swallow the click that follows a drag so it doesn't toggle anything */
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener("click", swallow, true);
    setTimeout(() => window.removeEventListener("click", swallow, true), 350);
    setDrag(null);
    if (to != null && to !== from) onMove(from, to);
  };
  const start = (i, x, y, target, isTouch) => {
    if (canDrag && !canDrag(items[i])) return false;
    if (target.closest && target.closest("input, textarea, select, [contenteditable=true], [data-no-drag]")) return false;
    if (handle && !(target.closest && target.closest("[data-drag-handle]"))) return false;
    stop();
    const onGrip = !!(target.closest && target.closest("[data-drag-grip]"));
    const s = { i, x0: x, y0: y, x, y, active: false, isTouch };
    st.current = s;
    if (onGrip) setTimeout(activate, 0);
    else if (isTouch) s.timer = setTimeout(activate, 260);
    const move = (cx, cy) => {
      s.x = cx; s.y = cy;
      if (!s.active) {
        if (onGrip) return;
        const far = Math.abs(cx - s.x0) > 12 || Math.abs(cy - s.y0) > 12;
        if (isTouch && far) stop();
        else if (!isTouch && Math.abs(cy - s.y0) > 5) activate();
        return;
      }
      update();
    };
    const onTouchMove = (ev) => { if (s.active || onGrip) ev.preventDefault(); const t = ev.touches[0]; if (t) move(t.clientX, t.clientY); };
    const onMouseMove = (ev) => move(ev.clientX, ev.clientY);
    const end = () => finish();
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", end);
    s.off = () => {
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", end);
    };
    return true;
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap, ...style }}>
      {items.map((it, i) => {
        let ty = 0, lifted = false, target = false;
        if (drag) {
          if (i === drag.from) { ty = drag.dy; lifted = true; }
          else if (mode === "insert") {
            if (drag.from < drag.to && i > drag.from && i <= drag.to) ty = -drag.pitch;
            if (drag.from > drag.to && i >= drag.to && i < drag.from) ty = drag.pitch;
          } else if (i === drag.to) target = true;
        }
        return (
          <div key={keyOf(it, i)} ref={(el) => { refs.current[i] = el; }}
            onTouchStart={(e) => { if (e.nativeEvent.__pdDrag) return; const t = e.touches[0]; if (start(i, t.clientX, t.clientY, e.target, true)) e.nativeEvent.__pdDrag = true; }}
            onMouseDown={(e) => { if (e.button !== 0 || e.nativeEvent.__pdDrag) return; if (start(i, e.clientX, e.clientY, e.target, false)) e.nativeEvent.__pdDrag = true; }}
            onContextMenu={(e) => { if (st.current) e.preventDefault(); }}
            style={{
              position: "relative",
              transform: ty || lifted ? `translateY(${ty}px)${lifted ? " scale(1.02)" : ""}` : undefined,
              transition: lifted ? "none" : "transform .18s ease",
              zIndex: lifted ? 40 : undefined,
              filter: lifted ? "drop-shadow(0 12px 22px rgba(0,0,0,0.45))" : undefined,
              outline: target ? `2px solid ${RED}` : undefined, outlineOffset: target ? 2 : undefined, borderRadius: target ? 12 : undefined,
              WebkitTouchCallout: "none",
            }}>
            {render(it, i, { dragging: lifted, target, active: !!drag })}
          </div>
        );
      })}
    </div>
  );
}

/* the little grip that says "you can drag this" */
const Grip = ({ size = 16, hint }) => hint ? (
  <GripVertical size={size} color={MUTED} style={{ flexShrink: 0, opacity: 0.75 }} />
) : (
  <span data-drag-grip aria-label="Drag to move" title="Drag to move"
    style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0, touchAction: "none", cursor: "grab",
      padding: 8, margin: -8, borderRadius: 8, WebkitTapHighlightColor: "transparent" }}>
    <GripVertical size={size} color={MUTED} style={{ opacity: 0.85 }} />
  </span>
);

/* ---------- image compression (keeps storage under limits) ---------- */
const compressImage = (file, maxW = 600, quality = 0.65) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

/* ---------- faint body outlines shown inside empty photo slots ---------- */
const BodyOutline = ({ view }) => (
  <svg viewBox="0 0 100 220" preserveAspectRatio="xMidYMid meet" aria-hidden="true"
    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0.13, pointerEvents: "none" }}>
    {view === "side" ? (
      <path fill={PAPER} d="M54 6c7 0 12 5 12 13 0 5-2 9-5 11l-1 4c7 4 10 10 10 18l-1 28c0 10-3 20-4 30l-2 40c0 20 1 35 1 48h-9v-46l-1-22-1 22v46h-9c0-13 1-28 1-48l-2-40c-1-10-4-20-4-30l-1-28c0-8 3-14 10-18l-1-4c-3-2-5-6-5-11 0-8 5-13 12-13z" />
    ) : (
      <path fill={PAPER} d="M50 6c7 0 12 5 12 13 0 5-2 9-5 11v4c11 3 18 8 19 18l2 26c0 6-4 8-7 6l-3-22-1 28c0 6-2 12-2 20l-2 40c0 20 1 35 1 48h-8c0-13-1-28-2-46l-4-32-4 32c-1 18-2 33-2 46h-8c0-13 1-28 1-48l-2-40c0-8-2-14-2-20l-1-28-3 22c-3 2-7 0-7-6l2-26c1-10 8-15 19-18v-4c-3-2-5-6-5-11 0-8 5-13 12-13z" />
    )}
  </svg>
);

/* ---------- Claude API helpers (used when the host provides API access; otherwise the built-in engine below takes over) ---------- */
async function askClaude(messages, maxTokens = 1000) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: maxTokens,
      messages,
    }),
  });
  if (!res.ok) throw new Error(`api ${res.status}`);
  const data = await res.json();
  const txt = (data.content || []).map((b) => (b.type === "text" ? b.text : "")).join("\n").trim();
  if (!txt) throw new Error("empty response");
  return txt;
}

const dataUrlToImageBlock = (dataUrl) => ({
  type: "image",
  source: { type: "base64", media_type: "image/jpeg", data: dataUrl.split(",")[1] },
});

/* ====================================================================== */
/* BUILT-IN COACHING ENGINE — runs fully inside the app, no external AI.  */
/* Used automatically whenever the Claude API isn't available (e.g. the   */
/* public web version).                                                   */
/* ====================================================================== */
const WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const TRAIN_DAY_IDX = { 3: [0, 2, 4], 4: [0, 1, 3, 4], 5: [0, 1, 2, 3, 4], 6: [0, 1, 2, 3, 4, 5] };

function localSplit(daysStr, minsStr, focus, goal) {
  const d = Math.min(Math.max(parseInt(daysStr, 10) || 6, 3), 6);
  const short = (parseInt(minsStr, 10) || 60) <= 45;
  const hyrox = /hyrox|endurance/i.test(focus);
  const fatLoss = /fat/i.test(focus);
  const sessions = {
    3: [
      ["Full Body A", "Squat focus plus push and pull compounds"],
      ["Full Body B", "Hinge focus plus presses and rows"],
      ["Full Body C", hyrox ? "Engine day: intervals, sled work, burpee circuit" : "Volume day: weak points and arms"],
    ],
    4: [
      ["Upper A", "Heavy presses and rows"],
      ["Lower A", "Squat focus, quads and calves"],
      ["Upper B", "Pull focus, shoulders and arms"],
      ["Lower B", hyrox ? "Hyrox engine: runs, sled push/pull, walking lunges" : "Hinge focus, hamstrings and glutes"],
    ],
    5: [
      ["Legs", hyrox ? "Half Hyrox circuit plus heavy lower work" : "Quad-dominant lower session"],
      ["Chest & Biceps", "Presses first, curls after"],
      ["Back & Triceps", "Rows and pulldowns, then pushdowns and dips"],
      ["Shoulders & Arms", "Overhead press, lateral raises, arm supersets"],
      [fatLoss ? "Conditioning" : "Upper Pump", fatLoss ? "Intervals, sled and core circuit" : "Higher-rep pressing and pulling volume"],
    ],
    6: [
      ["Legs", hyrox ? "Hyrox/CrossFit-style circuit: 4 rounds of 0.7 mi run plus a station" : "Heavy lower: squat, press, extend"],
      ["Chest & Biceps", "Push plus arms"],
      ["Back & Triceps", "Pull plus arms"],
      ["Hyrox + Shoulders", "Two run+station rounds, then strict delt work"],
      ["Chest & Biceps", "Push plus arms, higher reps"],
      ["Back & Triceps", "Pull plus arms, higher reps"],
    ],
  }[d];
  const idx = TRAIN_DAY_IDX[d];
  const days = WEEK.map((day, i) => {
    const s = idx.indexOf(i);
    return s >= 0
      ? { day, focus: sessions[s][0], notes: sessions[s][1] + (short ? " — superset accessories to stay inside your time cap" : "") }
      : { day, focus: "Rest", notes: "Walk, stretch, hydrate — recovery is where the growth happens" };
  });
  return {
    days,
    summary: `A ${d}-day week built for ${focus.toLowerCase()} at roughly ${minsStr} minutes per session. Add a little weight or a rep most weeks — progressive overload on this structure is what moves you toward ${goal || "your goal"}.`,
  };
}

const MEAL_LIB = {
  breakfast: ["eggs with oatmeal and berries", "greek yogurt with granola and honey", "protein shake with banana and peanut butter", "egg-white omelet with toast and fruit"],
  lunch: ["grilled chicken with rice and vegetables", "lean ground beef bowl with potatoes", "turkey wrap with a side salad", "salmon with quinoa and greens"],
  dinner: ["steak with sweet potato and asparagus", "chicken thighs with pasta and broccoli", "shrimp stir-fry over rice", "pork tenderloin with roasted vegetables"],
  snack: ["cottage cheese with pineapple", "a protein bar and an apple", "beef jerky and almonds", "rice cakes with peanut butter"],
};
const MEAL_SLOTS = { 1: ["dinner"], 2: ["lunch", "dinner"], 3: ["breakfast", "lunch", "dinner"], 4: ["breakfast", "lunch", "snack", "dinner"], 5: ["breakfast", "snack", "lunch", "snack", "dinner"], 6: ["breakfast", "snack", "lunch", "snack", "dinner", "snack"] };
const GOAL_CAL_PER_LB = { "Fat loss (cut)": 11.5, Maintain: 14, "Muscle gain (bulk)": 16, Recomposition: 13 };

function localDiet(profile, prefs) {
  const w = parseFloat(profile.weightLb) || 180;
  const goal = prefs.dietGoal || "Maintain";
  const cal = Math.round(((GOAL_CAL_PER_LB[goal] || 14) * w) / 50) * 50;
  const protein = Math.round(w);
  const banned = [
    ...(prefs.allergies || []).map((a) => a.toLowerCase().trim()),
    ...(prefs.dislikes || "").toLowerCase().split(",").map((s) => s.trim()),
  ].filter(Boolean);
  const ok = (food) => !banned.some((b) => food.toLowerCase().includes(b));
  const pick = (slot, n = 2) => {
    const opts = MEAL_LIB[slot].filter(ok);
    return (opts.length ? opts : ["a lean protein with a carb and vegetables you tolerate"]).slice(0, n);
  };
  const n = parseInt(prefs.mealsPerDay, 10);
  if (n === 0) {
    return `Overview: you're running a fasting protocol at about ${cal} calories and ${protein}g protein on eating days. Hold the fast with water, black coffee, and electrolytes (sodium, potassium, magnesium), and break it gently.

FASTING DAYS
Keep electrolytes up and stay busy through hunger waves — they pass. Light walking is fine; save hard sessions for eating days when possible.

REFEED / EATING DAYS
Break the fast with protein first — for example ${pick("lunch", 1)[0]}. Then eat normal whole-food meals to your ${cal}-calorie target, protein at every meal, and stop a couple hours before bed. If training fasted, put most carbs in the meal after your session.

${(prefs.allergies || []).length ? `Strictly excluded (allergies): ${prefs.allergies.join(", ")}. ` : ""}General guidance — adjust portions weekly based on the scale trend.`;
  }
  const slots = MEAL_SLOTS[Math.min(Math.max(n || 3, 1), 6)];
  const mealLines = (restDay) => slots.map((slot, i) => {
    const opts = pick(slot);
    return `Meal ${i + 1} (${slot}): ${opts[0]}${opts[1] ? `, or ${opts[1]}` : ""}${restDay && slot === "snack" ? " (halve this on rest days)" : ""}`;
  }).join("\n");
  return `Overview: aim for about ${cal} calories and ${protein}g protein daily for ${goal.toLowerCase()} at ${w} lb, spread over ${slots.length} meals. ${prefs.likes ? `Your staples — ${prefs.likes} — fit anywhere below; swap them in freely.` : "Swap in equivalent foods you enjoy — adherence beats perfection."}

TRAINING DAYS
${mealLines(false)}
Put your biggest carb meal after training. On your hardest conditioning day, add an extra carb portion at dinner.

REST DAY
${mealLines(true)}
Drop roughly 200 calories, mostly from carbs — keep protein identical.

${(prefs.allergies || []).length ? `Strictly excluded (allergies): ${prefs.allergies.join(", ")}. ` : ""}${prefs.schedule ? `Schedule note: ${prefs.schedule} — prep meals the night before where that bites. ` : ""}Weigh in weekly and adjust portions by the trend, not by a single day.`;
}

const GOAL_OPTIONS = [
  "Lose fat", "Build muscle", "Recomposition (lose fat + build muscle)", "Get stronger",
  "Hyrox/CrossFit & endurance performance", "Improve cardio & conditioning", "Athletic performance & speed",
  "Mobility & injury prevention", "General health & strength",
];
/* "Lose fat and build muscle" — primary goal first, then the second one */
const goalText = (profile, fallback = "general fitness") => {
  const g = [profile && profile.goal, profile && profile.goal2].filter(Boolean);
  return g.length ? g.join(" (top priority) and ") : fallback;
};
function localBmiInsight(bmi, cat, goal, picCount, h, w) {
  const parts = [`Your BMI comes out to ${bmi.toFixed(1)} at ${Math.floor(h / 12)}'${Math.round(h % 12)}\" and ${w} lb — the ${cat.toLowerCase()}.`];
  parts.push(
    cat === "Overweight" || cat === "Obese range"
      ? "Keep in mind BMI can't tell muscle from fat — people who train hard routinely read one category high, so treat it as a single data point rather than a verdict."
      : "BMI is a blunt tool — it says nothing about how much of that weight is muscle, so pair it with photos and how your training is progressing."
  );
  if (picCount > 0) parts.push(`You've attached ${picCount} photo${picCount > 1 ? "s" : ""} — the built-in engine can't read them visually, but keep taking them weekly in the same spot and lighting; the mirror trend beats the scale.`);
  const rec = {
    "Lose fat": "For fat loss, hold a modest calorie deficit and protect your protein — the 6-day split gives you plenty of output, so let the diet do the cutting.",
    "Build muscle": "For building muscle, eat at a small surplus and chase progressive overload — add a rep or a little weight most weeks.",
    "Recomposition (lose fat + build muscle)": "For recomposition, keep calories near maintenance, protein high (about 1g per lb), and let training quality drive the change.",
    "Hyrox/CrossFit & endurance performance": "For Hyrox/CrossFit performance, prioritize your engine work and fuel it — carbs around sessions, and don't skimp on sleep.",
    "General health & strength": "For general health and strength, consistency is the whole game — hit your sessions, walk daily, and sleep 7+ hours.",
    "Get stronger": "For strength, keep your main lifts heavy in the 3–6 rep range, rest fully between sets, and eat at maintenance or slightly above.",
    "Improve cardio & conditioning": "For conditioning, add 2–3 cardio sessions a week mixing easy zone-2 work with short intervals, and fuel them with carbs.",
    "Athletic performance & speed": "For athletic performance, train explosively — jumps, sprints and fast concentric reps — and recover hard between sessions.",
    "Mobility & injury prevention": "For mobility and injury prevention, warm up thoroughly, train full range of motion, and add 10 minutes of mobility work most days.",
  }[goal] || "Pick a specific goal in your profile and the recommendations here get sharper.";
  parts.push(rec);
  parts.push("This is an estimate from your numbers, not a medical measurement.");
  return parts.join(" ");
}

function localCoach(q, profile, dietPrefs) {
  const s = q.toLowerCase();
  const goal = profile.goal || "your goal";
  if (/(pace|pacing|run|running|mile)/.test(s))
    return "For Hyrox/CrossFit-style circuits, go out at a pace you could hold for twice the distance — the stations punish anyone who redlines the first run. Aim for controlled runs where you can still push the sled hard, and treat the last run as the one you empty the tank on. Practice running on tired legs; that's the whole sport.";
  if (/(before|pre[- ]?workout|after|post[- ]?workout)/.test(s) && /(eat|food|meal|fuel)/.test(s))
    return `Eat a carb + protein meal 90 minutes to 2 hours before training — something like rice and chicken or oatmeal and eggs. After, get protein and carbs within a couple of hours. On Monday legs especially, don't train under-fueled — that session is your hardest of the week. Keep it consistent with your ${dietPrefs?.dietGoal?.toLowerCase() || "diet"} targets.`;
  if (/(eat|food|meal|protein|carb|diet|nutrition|calorie)/.test(s))
    return `Anchor every meal on protein — about 1g per pound of bodyweight daily — then fill in carbs around training and keep fats moderate. Your Fuel tab can build the full plan around foods you actually like. For ${goal.toLowerCase()}, adherence beats any perfect macro split, so build meals you'll repeat without willpower.`;
  if (/(sore|pain|hurt|injur|tweak)/.test(s))
    return "Normal soreness fades in 48–72 hours and eases once you warm up — sharp, joint-specific, or one-sided pain does not. Train around it, not through it: swap the aggravating movement, drop the load, and if it persists more than a week or affects daily life, see a physio or doctor. Protecting a lift for a week beats losing a limb of training for months.";
  if (/(miss|skip|busy|only.*days|fewer|can'?t train)/.test(s))
    return "If the week shrinks, protect Monday legs first — it drives the most adaptation — then keep one push and one pull day. Cut the lighter volume days (Thursday first). Three hard, focused sessions beat six rushed ones; pick up the split where you left off rather than doubling up.";
  if (/(sleep|recover|rest|tired|fatigue)/.test(s))
    return "Recovery is where the growth happens: 7–9 hours of sleep, protein at every meal, and easy walking on rest days. If you're dragging for multiple sessions in a row, take an extra rest day — one deload day costs nothing; weeks of half-effort sessions cost a lot.";
  if (/(plateau|stuck|stall|not (losing|gaining|growing))/.test(s))
    return `Plateaus break with one variable at a time. Check the boring stuff first: are you actually adding weight or reps weekly, and is your food tracked honestly? For ${goal.toLowerCase()}, adjust calories by ~150–200 in the right direction, hold it two weeks, and judge by the trend — not a single weigh-in.`;
  if (/(lose|cut|fat|weight loss)/.test(s))
    return "Fat loss is a diet problem with a training safeguard: modest deficit, protein around 1g per pound, and keep lifting heavy so the weight you lose is fat, not muscle. The 6-day split already gives you output — resist the urge to add cardio before the diet is dialed.";
  return `Good question. With your goal set to ${goal.toLowerCase()}, the fundamentals are: hit the split consistently, progress something every week, protein at about 1g per pound, and sleep 7+. Ask me about pacing, food timing, soreness, plateaus, or what to cut on a short week — or use the AI button up top for a deeper dive with your preferred AI platform.`;
}

/* ---------- static program data ---------- */
const HYROX = [
  { run: "0.7 mi", station: "Sled push", detail: "2 lengths · eight 45 lb plates" },
  { run: "0.7 mi", station: "Lunges", detail: "70 lb EZ bar or two 35 lb dumbbells · 4 distances" },
];

const SPLIT = [
  {
    day: "Monday", focus: "Legs", tag: "HYROX / CROSSFIT", hyrox: true,
    exercises: [
      { name: "Box jumps or standing long jumps", sets: 4, reps: "3–5", note: "do these first — explosive, land quiet, full recovery" },
      { name: "Back squat or split squat", sets: 4, reps: "6–10", note: "after the circuit" },
      { name: "Hamstring curl machine", sets: 3, reps: "10–12", note: "superset with calf machine" },
      { name: "Calf machine", sets: 3, reps: "12–15", note: "superset with hamstring curls" },
    ],
  },
  {
    day: "Tuesday", focus: "Chest & Biceps", tag: "PUSH + ARMS",
    exercises: [
      { name: "Incline dumbbell press", sets: 4, reps: "8–12", note: "first exercise — solo, no superset" },
      { name: "Flat barbell bench press", sets: 4, reps: "6–10", note: "superset with barbell curl" },
      { name: "Barbell curl", sets: 4, reps: "8–12", note: "superset with flat bench" },
      { name: "Cable fly", sets: 3, reps: "12–15", note: "superset with hammer curl · slow negatives" },
      { name: "Hammer curl", sets: 3, reps: "10–12", note: "superset with cable fly" },
    ],
  },
  {
    day: "Wednesday", focus: "Back & Triceps", tag: "PULL + ARMS",
    exercises: [
      { name: "Lat pulldown", sets: 4, reps: "8–12", note: "first exercise — solo, no superset" },
      { name: "Barbell row", sets: 4, reps: "6–10", note: "superset with rope pushdown · flat back" },
      { name: "Rope pushdown", sets: 4, reps: "10–15", note: "superset with barbell row" },
      { name: "Seated cable row", sets: 3, reps: "10–12", note: "superset with dips · squeeze 1 sec" },
      { name: "Dips", sets: 3, reps: "8–12", note: "superset with cable row · bodyweight or assisted" },
    ],
  },
  {
    day: "Thursday", focus: "Hyrox + Shoulders", tag: "ENGINE + DELTS",
    exercises: [
      { name: "Hyrox station 1", sets: 1, reps: "round", note: "0.7 mile run + sled push" },
      { name: "Hyrox station 2", sets: 1, reps: "round", note: "0.7 mile run + 100 wall balls — break them up as needed" },
      { name: "Military press", sets: 4, reps: "8–12", note: "strict, full lockout" },
      { name: "Rear delt fly", sets: 4, reps: "8–12", note: "cables or fly machine" },
      { name: "Lateral raise", sets: 4, reps: "8–12", note: "light weight, strict form" },
    ],
  },
  {
    day: "Friday", focus: "Chest & Biceps", tag: "PUSH + ARMS",
    exercises: [
      { name: "Flat dumbbell press", sets: 4, reps: "8–12", note: "first exercise — solo, no superset" },
      { name: "Incline barbell press", sets: 4, reps: "6–10", note: "superset with EZ bar curl" },
      { name: "EZ bar curl", sets: 4, reps: "8–12", note: "superset with incline press" },
      { name: "Pec deck or dumbbell fly", sets: 3, reps: "12–15", note: "superset with cable curl · stretch focus" },
      { name: "Cable curl", sets: 3, reps: "12–15", note: "superset with pec deck · constant tension" },
    ],
  },
  {
    day: "Saturday", focus: "Back & Triceps", tag: "PULL + ARMS",
    exercises: [
      { name: "Pull-ups", sets: 4, reps: "6–10", note: "first exercise — solo · weighted or assisted" },
      { name: "T-bar or chest-supported row", sets: 4, reps: "8–12", note: "superset with cable tricep extensions" },
      { name: "Cable tricep extensions", sets: 4, reps: "8–10", note: "superset with T-bar row" },
      { name: "Straight-arm pulldown", sets: 3, reps: "12–15", note: "superset with skull crushers · lats only" },
      { name: "Skull crushers", sets: 3, reps: "10–12", note: "superset with straight-arm pulldown · elbows in" },
    ],
  },
  { day: "Sunday", focus: "Rest & Recovery", tag: "RECOVER", exercises: [] },
];

/* Pricing — every plan includes the app; the difference is how much direct access to Payton you get.
   Coaching plans bill month-to-month, or paid in full for 90 days at a lower total. */
const PIF_MONTHS = 3;
const PIF_LABEL = "90 days";
const PLANS = [
  {
    id: "basic",
    name: "Basic",
    sub: "The app + your AI coach",
    price: 4.99,
    per: "one-time purchase",
    flat: true,
    noAddon: true,
    store: "On iPhone, Basic is a one-time $4.99 App Store purchase.",
    features: [
      "Full app — workout split, Fuel, Track, accountability %",
      "AI coach — builds your splits & meal plans, answers questions",
      "Talk-through (voice) split builder",
      "Body comp check, weigh-ins & photo tracking",
    ],
    excludes: ["No direct access to Payton", "No community chat"],
  },
  {
    id: "onetime",
    name: "One-Time",
    sub: "One month with Payton",
    price: 500,
    per: "flat · one month, doesn't renew",
    flat: true,
    features: [
      "Everything in Basic",
      "Direct access to Payton for 1 month",
      "Personalized training program & nutrition plan",
      "Weekly check-ins · messaging within 24–48 hrs",
      "Community chat access",
    ],
  },
  {
    id: "standard",
    name: "Standard Coaching",
    sub: "Ongoing coaching",
    monthly: 350,
    pifTotal: 1000,
    features: [
      "Everything in One-Time — month after month",
      "Messaging with a response within 24–48 hrs",
      "Check-in every 2 weeks on your assigned day",
      "Optional 15-min 1:1 call every 2 weeks",
      "Program & nutrition updated after every check-in",
    ],
  },
  {
    id: "pro",
    name: "Pro Coaching",
    sub: "High access · high accountability",
    monthly: 500,
    pifTotal: 1400,
    features: [
      "Everything in Standard",
      "Payton's personal number — same-day replies",
      "Weekly check-in on your assigned day",
      "Weekly 15-min 1:1 coaching call",
      "Program & nutrition updated every week",
      "First pick of in-person times",
    ],
  },
];
const money = (n) => (n % 1 ? n.toFixed(2) : n.toLocaleString("en-US"));
/* what's due now for a plan + billing choice */
const planCharge = (p, billing) => {
  if (!p) return null;
  if (p.flat) return { amount: p.price, label: p.id === "basic" ? "one-time" : "flat · one month" };
  if (billing === "pif") return { amount: p.pifTotal, label: `paid in full · ${PIF_LABEL}` };
  return { amount: p.monthly, label: "per month · 3-month minimum" };
};
const ADDON = { name: "Weekly in-person training", price: 250, note: "Add to One-Time or any coaching plan · one-on-one with Payton each week" };

/* ---------- AI platform logos (tiny inline SVGs) ---------- */
const GoogleLogo = ({ s = 14 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z" />
    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.13-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z" />
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
  </svg>
);
const ChatGPTLogo = ({ s = 14 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true">
    <path fill="#10A37F" d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.073zM13.2599 22.4301a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6455zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.8956zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" />
  </svg>
);
const GeminiLogo = ({ s = 14 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true">
    <defs>
      <linearGradient id="pdGemGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#4E8DF5" />
        <stop offset="55%" stopColor="#9168C0" />
        <stop offset="100%" stopColor="#F49C46" />
      </linearGradient>
    </defs>
    <path fill="url(#pdGemGrad)" d="M12 24A14.3 14.3 0 0 0 0 12 14.3 14.3 0 0 0 12 0a14.3 14.3 0 0 0 12 12 14.3 14.3 0 0 0-12 12z" />
  </svg>
);
const ClaudeLogo = ({ s = 14 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true">
    <path fill="#D97757" d="M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.583.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.352-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z" />
  </svg>
);
const PerplexityLogo = ({ s = 14 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true">
    <path fill="#20808D" d="M22.3977 7.0896h-2.3106V.0676l-7.5094 6.3542V.1577h-1.1554v6.1966L4.4904 0v7.0896H1.6023v10.3976h2.8882V24l6.932-6.3591v6.2005h1.1554v-6.0469l6.9318 6.1807v-6.4879h2.8882V7.0896zm-3.4657-4.531v4.531h-5.355l5.355-4.531zm-13.2862.0676 4.8691 4.4634H5.6458V2.6262zM2.7576 16.332V8.245h7.8476l-6.1149 6.1147v1.9723H2.7576zm2.8882 5.0404v-3.8852h.0001v-2.6488l5.7763-5.7764v7.0111l-5.7764 5.2993zm12.7086.0248-5.7766-5.1509V9.0618l5.7766 5.7766v6.5588zm2.8882-5.0652h-1.733v-1.9723L13.3948 8.245h7.8478v8.087z" />
  </svg>
);
const GrokLogo = ({ s = 14 }) => (
  /* official Grok mark — vector sourced from grok.com */
  <svg viewBox="0 0 34 33" width={s} height={s} aria-hidden="true">
    <g fill={PAPER}>
      <path d="M13.2371 21.0407L24.3186 12.8506C24.8619 12.4491 25.6384 12.6057 25.8973 13.2294C27.2597 16.5185 26.651 20.4712 23.9403 23.1851C21.2297 25.8989 17.4581 26.4941 14.0108 25.1386L10.2449 26.8843C15.6463 30.5806 22.2053 29.6665 26.304 25.5601C29.5551 22.3051 30.562 17.8683 29.6205 13.8673L29.629 13.8758C28.2637 7.99809 29.9647 5.64871 33.449 0.844576C33.5314 0.730667 33.6139 0.616757 33.6964 0.5L29.1113 5.09055V5.07631L13.2343 21.0436" />
      <path d="M10.9503 23.0313C7.07343 19.3235 7.74185 13.5853 11.0498 10.2763C13.4959 7.82722 17.5036 6.82767 21.0021 8.2971L24.7595 6.55998C24.0826 6.07017 23.215 5.54334 22.2195 5.17313C17.7198 3.31926 12.3326 4.24192 8.67479 7.90126C5.15635 11.4239 4.0499 16.8403 5.94992 21.4622C7.36924 24.9165 5.04257 27.3598 2.69884 29.826C1.86829 30.7002 1.0349 31.5745 0.36364 32.5L10.9474 23.0341" />
    </g>
  </svg>
);

/* ---------- AI platform config (default: ChatGPT) ---------- */
const AI_FOLDER = 'Keep this chat and all my future PDray Performance chats organized in a folder/project named "pdray performance" — create it if it does not exist yet.';
const AI_CONTEXT = `You are my PDray Performance training assistant (my online personal training program, app: https://pdrayday.github.io/pd-performance/). My default program is a 6-day split: Monday — Legs with a Hyrox/CrossFit-style circuit (rounds of a 0.7 mi run + a station: sled push 2 lengths with eight 45 lb plates, lunges with a 70 lb EZ bar for 4 distances), then box jumps, squats or split squats, and a hamstring-curl/calf superset. Tuesday & Friday — Chest & Biceps (first exercise solo, then supersets). Wednesday & Saturday — Back & Triceps (same structure). Thursday — Hyrox stations (0.7 mi run + sled push, 0.7 mi run + 100 wall balls) plus Shoulders (military press, rear delts, lateral raises, 4x8-12). Sunday — full rest. Every session starts with warm-up cardio (1 mile easy run or 15 min stair stepper) and ends with abs, except leg days (Mon/Thu). If I miss a day I combine it with the next day instead of skipping it. Nutrition rules: high protein (about 1 g per lb of body weight), extra carbs must be earned with cardio — run first, then eat the carbs — and about 120 oz of water daily. Act as my expert coach for training, nutrition, recovery, and motivation: answer my questions, adjust workouts to my schedule and equipment, suggest meals that hit my macros, and keep everything consistent with this program. Keep answers practical, specific, and concise.`;
const AI_INTRO = `${AI_FOLDER}\n\n${AI_CONTEXT}`;
const AI_PLATFORMS = [
  { id: "google", name: "Google", Logo: GoogleLogo, url: `https://www.google.com/search?udm=50&q=${encodeURIComponent(AI_INTRO)}` },
  { id: "chatgpt", name: "ChatGPT", Logo: ChatGPTLogo, url: `https://chatgpt.com/?q=${encodeURIComponent(AI_INTRO)}` },
  { id: "gemini", name: "Gemini", Logo: GeminiLogo, url: "https://gemini.google.com/app" },
  { id: "claude", name: "Claude", Logo: ClaudeLogo, url: `https://claude.ai/new?q=${encodeURIComponent(AI_INTRO)}` },
  { id: "perplexity", name: "Perplexity", Logo: PerplexityLogo, url: `https://www.perplexity.ai/search?q=${encodeURIComponent(AI_INTRO)}` },
  { id: "grok", name: "Grok", Logo: GrokLogo, url: `https://grok.com/?q=${encodeURIComponent(AI_INTRO)}` },
];
const aiLink = (id, prompt) => {
  const q = encodeURIComponent(`${AI_FOLDER}\n\n${prompt}`);
  switch (id) {
    case "google": return `https://www.google.com/search?udm=50&q=${q}`;
    case "gemini": return "https://gemini.google.com/app";
    case "claude": return `https://claude.ai/new?q=${q}`;
    case "perplexity": return `https://www.perplexity.ai/search?q=${q}`;
    case "grok": return `https://grok.com/?q=${q}`;
    default: return `https://chatgpt.com/?q=${q}`;
  }
};

const getPlatform = (id) => AI_PLATFORMS.find((p) => p.id === id) || AI_PLATFORMS.find((p) => p.id === "chatgpt");

/* ---------- client PINs — each client gets a private space on any device ---------- */
const DEFAULT_CLIENTS = [
  { pin: "1111", name: "Logan", cid: "logan" },
  { pin: "2222", name: "CJ", cid: "cj" },
];
const clientPinLogin = (pin, extraClients) => {
  const all = [...(extraClients || []), ...DEFAULT_CLIENTS];
  const c = all.find((x) => x.pin === pin.trim());
  if (!c) return false;
  try {
    const ns = `c${c.pin}:`;
    localStorage.setItem("pt-web:ns", ns);
    localStorage.setItem(`pt-web:${ns}pt:session`, JSON.stringify({ provider: "pin", name: c.name, at: Date.now() }));
    const profKey = `pt-web:${ns}pt:profile`;
    if (!localStorage.getItem(profKey)) {
      localStorage.setItem(profKey, JSON.stringify({ name: c.name, age: "", heightIn: "", weightLb: "", goal: "", addon: false, aiPlatform: "chatgpt" }));
    }
    /* preload this client's coach-assigned program (from clients.js) into their space */
    try {
      const prog = (window.PD_CLIENT_PROGRAMS || {})[c.cid];
      if (prog) {
        const P = `pt-web:${ns}`;
        const appliedRaw = localStorage.getItem(`${P}pt:client-applied`);
        const applied = appliedRaw ? JSON.parse(appliedRaw) : null;
        if (!applied || applied.v !== prog.v) {
          localStorage.setItem(`${P}pt:custom-split`, JSON.stringify(prog.split));
          localStorage.setItem(`${P}pt:diet-plan`, JSON.stringify(prog.dietPlan));
          localStorage.setItem(`${P}pt:diet-prefs`, JSON.stringify(prog.dietPrefs));
          const cur = JSON.parse(localStorage.getItem(profKey) || "{}");
          Object.entries(prog.profile || {}).forEach(([k, v]) => { if (!cur[k]) cur[k] = v; });
          localStorage.setItem(profKey, JSON.stringify(cur));
          localStorage.setItem(`${P}pt:client-applied`, JSON.stringify({ id: c.cid, v: prog.v, at: new Date().toISOString() }));
        }
      }
    } catch {}
    window.location.reload();
  } catch { return false; }
  return true;
};

/* ---------- SEO / GEO content (rendered in footer + JSON-LD) ---------- */
const SEO_DESC = "PDray Performance is an online personal training program: a customizable muscle-building split, an optional Hyrox/CrossFit-style conditioning day, AI-built custom workout splits and diet plans, accountability tracking, and optional in-person coaching. Get the app and AI coach for a one-time $4.99, or work with Payton directly — one month for $500, or ongoing coaching from $350/month.";
const FAQS = [
  {
    q: "What is PDray Performance?",
    a: "PDray Performance is an online personal training program built around a customizable training split — push/pull muscle-building sessions with an optional Hyrox/CrossFit-style conditioning day — plus AI-generated custom workout splits, personalized diet plans, daily accountability tracking, and a group community.",
  },
  {
    q: "How much does online personal training with PDray Performance cost?",
    a: "Basic is a one-time $4.99: the full app with an AI coach that builds your splits and meal plans — no direct access to Payton and no community chat. One-Time is $500 for one month of direct coaching with a personalized program and nutrition plan. Standard Coaching is $350/month, or $1,000 for 90 days paid in full; Pro Coaching (weekly check-ins, weekly calls, same-day messaging) is $500/month, or $1,400 for 90 days paid in full. Both coaching plans have a 3-month minimum, then continue month to month. Weekly in-person training can be added to One-Time or any coaching plan for $250/month.",
  },
  {
    q: "Do I get a custom workout and diet plan?",
    a: "Yes. The app builds a custom weekly training split around your schedule, session length, and goal, and a personalized diet plan that accounts for foods you like, foods you avoid, and allergies — for fat loss, muscle gain, recomposition, or Hyrox/CrossFit and endurance performance.",
  },
];

/* the most-asked training & health questions in the industry — shown on the FAQ page */
const INDUSTRY_FAQS = [
  { q: "How many days a week should I work out?", a: "3 to 6, depending on your recovery and schedule. Beginners do great on 3 full-body days; more experienced lifters can split across 4–6. More days aren't automatically better — consistency and recovery are what drive progress." },
  { q: "How much protein do I need?", a: "A practical target is 0.7–1 gram per pound of bodyweight per day (about 1.6–2.2 g/kg), spread across your meals. It supports muscle growth, keeps you full, and protects muscle while dieting." },
  { q: "Cardio or weights for fat loss?", a: "A calorie deficit drives fat loss — training decides what you keep. Lifting preserves muscle so the weight you lose is fat; cardio adds calorie burn and heart health. The best results come from both, with the diet doing the heavy lifting." },
  { q: "How long until I see results?", a: "Strength climbs within 2–4 weeks, visible muscle changes usually take 8–12 weeks of consistent training and eating, and sustainable fat loss runs about 0.5–2 lb per week. Photos and measurements show progress before the mirror does." },
  { q: "Can I lose fat and build muscle at the same time?", a: "Yes — especially if you're newer to lifting, returning after a break, or carrying extra body fat. Keep protein high, train hard with progressive overload, and hold a small calorie deficit or maintenance intake." },
  { q: "Should I take creatine?", a: "Creatine monohydrate is the most-researched supplement in sports nutrition — 3–5 g daily supports strength, power, and muscle. It's considered safe for healthy adults; check with your doctor if you have kidney conditions." },
  { q: "Do I need to be sore for a workout to count?", a: "No. Soreness mostly reflects novelty, not effectiveness. Progress comes from progressive overload — gradually adding weight, reps, or quality sets — not from chasing pain." },
  { q: "How much sleep do I need?", a: "7–9 hours. Sleep is when you actually recover and grow — it improves strength, hormone balance, appetite control, and injury resistance. It's the cheapest performance enhancer there is." },
  { q: "What's the best diet?", a: "The one you can stick to. Anchor every meal on protein, build around mostly whole foods, and set calories to match your goal. Keto, fasting, and macro tracking all work when they create the right calorie balance for you." },
  { q: "How much water should I drink?", a: "A good starting point is about half your bodyweight in ounces per day (a 180 lb person: ~90 oz), adding more around training and sweat-heavy sessions. Pale-yellow urine is the simple check." },
];

/* ---------- small UI atoms ---------- */
const Eyebrow = ({ children }) => (
  <h2 className="uppercase flex items-center" style={{ ...fontDisplay, color: RED, letterSpacing: "0.16em", fontSize: 15, fontWeight: 700, lineHeight: 1.2, margin: 0 }}>
    <span aria-hidden="true" style={{ display: "inline-block", width: 4, height: 17, background: SATIN, borderRadius: 99, marginRight: 10, flexShrink: 0 }} />
    {children}
  </h2>
);

/* ---------- motion & texture ---------- */
const REDUCED = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();
/* faint red + white blotches drifting behind everything — site and app */
const Blotches = ({ style }) => (
  <div aria-hidden="true" className="pd-blot" style={style}><i /><i /><i /><i /><i /><i /></div>
);
/* numbers that count up (accountability %, site stats) */
function CountUp({ to, dur = 900, lazy = false }) {
  const isNum = typeof to === "number" && isFinite(to);
  const [v, setV] = useState(isNum && !REDUCED ? 0 : to);
  const [go, setGo] = useState(!lazy);
  const prev = useRef(0);
  const ref = useRef(null);
  useEffect(() => {
    if (!lazy || go) return;
    const el = ref.current;
    if (!el || !window.IntersectionObserver) { setGo(true); return; }
    const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { setGo(true); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [lazy, go]);
  useEffect(() => {
    if (!go) return;
    if (!isNum || REDUCED) { setV(to); prev.current = to; return; }
    const a = prev.current, b = to;
    if (a === b) { setV(b); return; }
    let raf; const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      setV(Math.round(a + (b - a) * e));
      if (k < 1) raf = requestAnimationFrame(step); else prev.current = b;
    };
    raf = requestAnimationFrame(step);
    return () => { cancelAnimationFrame(raf); prev.current = b; };
  }, [to, go]);
  return <span ref={ref}>{v}</span>;
}

const Card = ({ children, style, className }) => (
  <div className={className} style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, padding: 18, ...style }}>
    {children}
  </div>
);

const Btn = ({ children, onClick, variant = "red", disabled, style }) => {
  const base = {
    ...fontDisplay, letterSpacing: "0.08em", fontWeight: 600, fontSize: 13,
    padding: "9px 15px", borderRadius: 99, cursor: disabled ? "not-allowed" : "pointer",
    border: "1px solid transparent", opacity: disabled ? 0.5 : 1,
    display: "inline-flex", alignItems: "center", gap: 8, transition: "transform .08s ease",
  };
  const variants = {
    red: { background: SATIN, color: PAPER },
    ghost: { background: "transparent", color: PAPER, border: `1px solid ${LINE}` },
    white: { background: PAPER, color: INK },
  };
  return (
    <button onClick={onClick} disabled={disabled} className="uppercase active:scale-95" style={{ ...base, ...variants[variant], ...style }}>
      {children}
    </button>
  );
};

const Field = ({ label, children }) => (
  <label className="block">
    <div style={{ ...fontBody, color: MUTED, fontSize: 12, marginBottom: 6 }}>{label}</div>
    {children}
  </label>
);

const inputStyle = {
  ...fontBody, width: "100%", background: SURFACE2, border: `1px solid ${LINE}`,
  borderRadius: 10, color: PAPER, padding: "10px 12px", fontSize: 14, outline: "none",
};

/* photo picker button */
function PhotoPick({ onPick, label = "Add photo", icon: Icon = Camera }) {
  const ref = useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*" style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            try { onPick(await compressImage(f)); } catch { alert("Couldn't read that photo."); }
          }
          e.target.value = "";
        }} />
      <Btn variant="ghost" onClick={() => ref.current?.click()}><Icon size={14} /> {label}</Btn>
    </>
  );
}

/* tiny camera button — photo or short video, for per-exercise form checks */
function TinySnap({ onSave }) {
  const ref = useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*,video/*" style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) { return; }
          try {
            if (f.type.startsWith("video/")) {
              if (f.size > 1500000) {
                alert("That video is too big to store in the app — text it to your coach for the form check.");
              } else {
                const r = new FileReader();
                r.onload = () => onSave(r.result, true);
                r.readAsDataURL(f);
              }
            } else {
              onSave(await compressImage(f, 500, 0.65), false);
            }
          } catch { alert("Couldn't read that file."); }
          e.target.value = "";
        }} />
      <button onClick={() => ref.current?.click()} title="Upload a photo or short video for a form check" aria-label="Upload a form-check photo or video"
        style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 7, width: 26, height: 26, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, padding: 0 }}>
        <Camera size={13} color={RED} />
      </button>
    </>
  );
}

const SnapThumb = ({ x, size = 26 }) => x.video ? (
  <video src={x.photo} muted playsInline style={{ width: size, height: size, objectFit: "cover", borderRadius: 6, border: `1px solid ${LINE}` }} />
) : (
  <img src={x.photo} alt={x.label || "snap"} style={{ width: size, height: size, objectFit: "cover", borderRadius: 6, border: `1px solid ${LINE}` }} />
);

/* green completion checkbox — sits next to every camera */
const GREEN = "var(--green)";
function DoneBox({ id, isDone, toggleDone }) {
  const on = isDone(id);
  return (
    <button onClick={() => toggleDone(id)} title={on ? "Completed — tap to undo" : "Mark as completed"} aria-label={on ? "Completed — tap to undo" : "Mark as completed"}
      className={on ? "pd-donebox on" : "pd-donebox"}
      style={{ background: on ? "rgba(22,163,74,0.15)" : SURFACE2, border: `1.5px solid ${on ? GREEN : LINE}`, borderRadius: 7, width: 26, height: 26, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, padding: 0, transition: "border-color .12s, background .12s" }}>
      <Check size={15} className={on ? "pd-check" : undefined} color={on ? GREEN : MUTED} strokeWidth={on ? 3 : 2} style={{ opacity: on ? 1 : 0.4 }} />
    </button>
  );
}

/* one-tap iMessage check-in to the coach */
function CheckInCard({ summary, phone, copyText, copyLabel }) {
  const num = (phone || "").replace(/[^+\d]/g, "");
  const [copied, setCopied] = useState(false);
  return (
    <Card>
      <div className="flex items-center justify-between">
        <Eyebrow>Daily check-in</Eyebrow>
        <MessageCircle size={16} color={GREEN} />
      </div>
      <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, lineHeight: 1.55, marginTop: 8 }}>
        Done for the day? Text your coach the full checklist, or copy this tab's list to paste into a group chat on Community.
      </p>
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <Btn onClick={() => { window.location.href = `sms:${num}&body=${encodeURIComponent(summary)}`; }}>
          <MessageCircle size={14} /> Text my coach
        </Btn>
        {copyText && (
          <Btn variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(copyText); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {} }}>
            {copied ? <Check size={14} color={GREEN} /> : <ClipboardList size={14} />} {copied ? "Copied" : copyLabel || "Copy for chat"}
          </Btn>
        )}
      </div>
    </Card>
  );
}

/* ---------- quick macro calculator (works offline, instant) ----------
   per = [calories, protein g, fat g, carbs g] for ONE unit `u`; def = servings when no amount is given.
   brand entries win over generic matches ("nurri protein shake" → Nurri, not a scoop of whey). */
const FOOD_DB = [
  /* ready-to-drink shakes & bars (per can/bottle/bar) */
  { n: "Nurri protein shake", k: ["nurri", "nuri", "nurrie"], u: "each", per: [150, 30, 2.5, 3], def: 1, brand: 1 },
  { n: "Fairlife Core Power Elite (42g)", k: ["core power elite", "elite 42"], u: "each", per: [230, 42, 4.5, 8], def: 1, brand: 1 },
  { n: "Fairlife Core Power (26g)", k: ["core power"], u: "each", per: [170, 26, 4.5, 8], def: 1, brand: 1 },
  { n: "Fairlife protein shake", k: ["fairlife"], u: "each", per: [150, 30, 2.5, 4], def: 1, brand: 1 },
  { n: "Premier Protein shake", k: ["premier protein", "premier shake", "premier"], u: "each", per: [160, 30, 3, 5], def: 1, brand: 1 },
  { n: "Muscle Milk", k: ["muscle milk"], u: "each", per: [160, 25, 4.5, 9], def: 1, brand: 1 },
  { n: "Owyn shake", k: ["owyn"], u: "each", per: [180, 20, 7, 10], def: 1, brand: 1 },
  { n: "Quest bar", k: ["quest bar", "quest"], u: "each", per: [190, 21, 8, 22], def: 1, brand: 1 },
  { n: "Built bar", k: ["built bar"], u: "each", per: [130, 17, 4.5, 16], def: 1, brand: 1 },
  { n: "RXBAR", k: ["rxbar", "rx bar"], u: "each", per: [210, 12, 9, 23], def: 1, brand: 1 },
  { n: "Celsius", k: ["celsius"], u: "each", per: [10, 0, 0, 2], def: 1, brand: 1 },
  { n: "Chipotle bowl", k: ["chipotle bowl", "chipotle"], u: "each", per: [750, 50, 25, 75], def: 1, brand: 1 },
  { n: "Chick-fil-A sandwich", k: ["chick fil a sandwich", "chickfila sandwich", "chick-fil-a sandwich"], u: "each", per: [440, 28, 17, 41], def: 1, brand: 1 },
  { n: "Chick-fil-A nuggets (12)", k: ["chick fil a nuggets", "chick-fil-a nuggets", "cfa nuggets"], u: "each", per: [380, 40, 17, 16], def: 1, brand: 1 },
  { n: "Ready-to-drink protein shake", k: ["protein drink", "rtd shake", "protein milk"], u: "each", per: [160, 30, 3, 5], def: 1 },
  { n: "Protein bar", k: ["protein bar"], u: "each", per: [200, 20, 8, 22], def: 1 },
  { n: "Protein shake (1 scoop)", k: ["protein shake", "protein scoop", "whey", "protein powder", "shake", "scoop of protein", "scoops of protein"], u: "scoop", per: [120, 24, 1.5, 3], def: 1 },

  /* meat & fish (per cooked oz) */
  { n: "Ribeye", k: ["ribeye", "rib eye"], u: "oz", per: [82, 6.7, 6, 0], def: 10 },
  { n: "Ground beef", k: ["ground beef", "hamburger meat", "beef patty"], u: "oz", per: [72, 7, 4.8, 0], def: 6 },
  { n: "Steak", k: ["steak", "sirloin", "filet", "flank", "beef", "tri tip"], u: "oz", per: [58, 8, 2.7, 0], def: 8 },
  { n: "Chicken wings", k: ["chicken wing", "wing"], u: "each", per: [90, 8, 6, 0], def: 6 },
  { n: "Chicken thigh", k: ["chicken thigh", "thigh"], u: "oz", per: [60, 7.5, 3.3, 0], def: 5 },
  { n: "Rotisserie chicken", k: ["rotisserie"], u: "oz", per: [55, 7.5, 2.7, 0], def: 6 },
  { n: "Chicken nuggets", k: ["nugget", "chicken tender", "tender"], u: "each", per: [48, 3, 2.8, 3], def: 8 },
  { n: "Chicken breast", k: ["chicken breast", "grilled chicken", "chicken"], u: "oz", per: [47, 8.8, 1, 0], def: 6 },
  { n: "Ground turkey", k: ["ground turkey", "turkey"], u: "oz", per: [50, 7, 2.3, 0], def: 6 },
  { n: "Deli meat", k: ["deli", "lunch meat", "ham", "turkey slices"], u: "oz", per: [30, 5, 1, 1], def: 3 },
  { n: "Pork chop", k: ["pork chop", "pork loin", "pork"], u: "oz", per: [55, 7.5, 2.5, 0], def: 6 },
  { n: "Salmon", k: ["salmon"], u: "oz", per: [58, 6.3, 3.7, 0], def: 6 },
  { n: "Tuna", k: ["tuna"], u: "oz", per: [33, 7.3, 0.3, 0], def: 5 },
  { n: "White fish", k: ["tilapia", "cod", "white fish", "halibut", "fish"], u: "oz", per: [31, 6.5, 0.3, 0], def: 6 },
  { n: "Shrimp", k: ["shrimp", "prawn"], u: "oz", per: [28, 6, 0.3, 0], def: 5 },
  { n: "Beef jerky", k: ["jerky"], u: "oz", per: [116, 9, 7, 3], def: 1 },
  { n: "Bacon", k: ["bacon"], u: "slice", per: [43, 3, 3.3, 0.1], def: 3 },
  { n: "Sausage", k: ["sausage", "brat", "hot dog"], u: "each", per: [170, 8, 15, 1], def: 2 },

  /* eggs & dairy */
  { n: "Egg whites", k: ["egg white", "liquid egg"], u: "cup", per: [126, 26, 0, 2], def: 1 },
  { n: "Eggs", k: ["egg"], u: "each", per: [72, 6.3, 4.8, 0.4], def: 2 },
  { n: "Greek yogurt", k: ["greek yogurt", "oikos", "triple zero", "yogurt"], u: "each", per: [120, 15, 0.5, 8], def: 1 },
  { n: "Cottage cheese", k: ["cottage cheese"], u: "cup", per: [200, 26, 5, 10], def: 1 },
  { n: "String cheese", k: ["string cheese", "cheese stick"], u: "each", per: [80, 7, 6, 1], def: 1 },
  { n: "Cheese", k: ["cheese"], u: "oz", per: [110, 7, 9, 0.5], def: 1 },
  { n: "Chocolate milk", k: ["chocolate milk"], u: "cup", per: [190, 8, 5, 30], def: 1 },
  { n: "Almond milk", k: ["almond milk"], u: "cup", per: [35, 1, 2.5, 1], def: 1 },
  { n: "Milk", k: ["milk"], u: "cup", per: [122, 8, 5, 12], def: 1 },
  { n: "Ice cream", k: ["ice cream"], u: "cup", per: [270, 5, 14, 32], def: 1 },

  /* carbs */
  { n: "Rice cakes", k: ["rice cake"], u: "each", per: [35, 0.7, 0.3, 7.3], def: 2 },
  { n: "Brown rice", k: ["brown rice"], u: "cup", per: [216, 5, 1.8, 45], def: 1 },
  { n: "Rice", k: ["white rice", "jasmine rice", "rice"], u: "cup", per: [205, 4.3, 0.4, 45], def: 1 },
  { n: "Sweet potato", k: ["sweet potato", "yam"], u: "each", per: [115, 2, 0.1, 27], def: 1 },
  { n: "Mashed potatoes", k: ["mashed potato"], u: "cup", per: [210, 4, 9, 30], def: 1 },
  { n: "French fries", k: ["french fries", "fries"], u: "each", per: [365, 4, 17, 48], def: 1 },
  { n: "Potato", k: ["potato"], u: "each", per: [160, 4, 0.2, 37], def: 1 },
  { n: "Oatmeal", k: ["oats", "oatmeal"], u: "cup", per: [307, 11, 5, 55], def: 0.5 },
  { n: "Cream of rice", k: ["cream of rice", "cream of wheat"], u: "cup", per: [160, 3, 0, 36], def: 0.5 },
  { n: "Granola", k: ["granola"], u: "cup", per: [450, 10, 18, 64], def: 0.5 },
  { n: "Cereal", k: ["cereal", "cheerios", "frosted flakes"], u: "cup", per: [130, 3, 1.5, 28], def: 1.5 },
  { n: "Bagel", k: ["bagel"], u: "each", per: [280, 11, 1.5, 56], def: 1 },
  { n: "English muffin", k: ["english muffin"], u: "each", per: [130, 5, 1, 26], def: 1 },
  { n: "Pancakes", k: ["pancake"], u: "each", per: [90, 2.5, 3, 13], def: 3 },
  { n: "Waffle", k: ["waffle"], u: "each", per: [100, 2.5, 3.5, 15], def: 2 },
  { n: "Tortilla", k: ["tortilla", "wrap"], u: "each", per: [140, 4, 3.5, 24], def: 1 },
  { n: "Bread", k: ["bread", "toast"], u: "slice", per: [80, 4, 1, 14], def: 2 },
  { n: "Pasta", k: ["pasta", "spaghetti", "noodle", "macaroni"], u: "cup", per: [220, 8, 1.3, 43], def: 1.5 },
  { n: "Quinoa", k: ["quinoa"], u: "cup", per: [222, 8, 3.6, 39], def: 1 },
  { n: "Beans", k: ["black beans", "pinto beans", "beans"], u: "cup", per: [227, 15, 0.9, 41], def: 0.5 },
  { n: "Chips", k: ["chips", "doritos"], u: "oz", per: [150, 2, 9, 16], def: 1 },
  { n: "Pretzels", k: ["pretzel"], u: "oz", per: [110, 3, 1, 23], def: 1 },
  { n: "Cookie", k: ["cookie"], u: "each", per: [160, 2, 8, 21], def: 1 },

  /* fruit & veg */
  { n: "Banana", k: ["banana"], u: "each", per: [105, 1.3, 0.4, 27], def: 1 },
  { n: "Apple", k: ["apple"], u: "each", per: [95, 0.5, 0.3, 25], def: 1 },
  { n: "Orange", k: ["orange", "clementine"], u: "each", per: [62, 1.2, 0.2, 15], def: 1 },
  { n: "Berries", k: ["berries", "strawberr", "blueberr", "raspberr"], u: "cup", per: [65, 1, 0.4, 16], def: 1 },
  { n: "Grapes", k: ["grape"], u: "cup", per: [104, 1, 0.2, 27], def: 1 },
  { n: "Pineapple", k: ["pineapple", "mango"], u: "cup", per: [90, 1, 0.3, 23], def: 1 },
  { n: "Avocado", k: ["avocado", "guac"], u: "each", per: [240, 3, 22, 13], def: 0.5 },
  { n: "Vegetables", k: ["broccoli", "asparagus", "green beans", "veggies", "vegetables", "salad", "greens", "spinach", "zucchini", "peppers", "carrots"], u: "cup", per: [35, 2.5, 0.3, 7], def: 1.5 },

  /* fats & extras */
  { n: "Peanut butter", k: ["peanut butter", "almond butter", "pb"], u: "tbsp", per: [95, 4, 8, 3.5], def: 2 },
  { n: "Nuts", k: ["almonds", "cashews", "walnuts", "peanuts", "nuts", "trail mix"], u: "oz", per: [165, 6, 14, 6], def: 1 },
  { n: "Olive oil", k: ["olive oil", "oil"], u: "tbsp", per: [119, 0, 13.5, 0], def: 1 },
  { n: "Butter", k: ["butter"], u: "tbsp", per: [102, 0.1, 11.5, 0], def: 1 },
  { n: "Honey", k: ["honey", "syrup", "maple"], u: "tbsp", per: [60, 0, 0, 16], def: 1 },
  { n: "Mayo", k: ["mayo", "ranch"], u: "tbsp", per: [94, 0, 10, 0.5], def: 1 },
  { n: "Hummus", k: ["hummus"], u: "tbsp", per: [35, 1, 2.5, 2], def: 2 },
  { n: "Creamer", k: ["creamer"], u: "tbsp", per: [35, 0, 1.5, 5], def: 2 },

  /* zero / near-zero drinks */
  { n: "Water / black coffee / diet soda", k: ["water", "black coffee", "coffee", "diet coke", "diet soda", "coke zero", "zero sugar", "diet", "tea", "electrolytes", "lmnt"], u: "each", per: [5, 0, 0, 1], def: 1 },

  /* meals & drinks */
  { n: "Burrito", k: ["burrito"], u: "each", per: [650, 32, 24, 70], def: 1 },
  { n: "Burrito bowl", k: ["burrito bowl", "rice bowl", "poke bowl", "poke"], u: "each", per: [700, 45, 22, 70], def: 1 },
  { n: "Burger", k: ["cheeseburger", "burger"], u: "each", per: [500, 28, 26, 38], def: 1 },
  { n: "Pizza", k: ["pizza"], u: "slice", per: [285, 12, 10, 36], def: 2 },
  { n: "Tacos", k: ["taco"], u: "each", per: [190, 10, 9, 17], def: 3 },
  { n: "Quesadilla", k: ["quesadilla"], u: "each", per: [530, 27, 28, 42], def: 1 },
  { n: "Sushi roll", k: ["sushi", "roll"], u: "each", per: [300, 10, 5, 45], def: 2 },
  { n: "Sandwich", k: ["sandwich", "sub"], u: "each", per: [420, 24, 15, 44], def: 1 },
  { n: "PB&J", k: ["pb&j", "pbj", "pb and j"], u: "each", per: [380, 12, 16, 48], def: 1 },
  { n: "Ramen", k: ["ramen"], u: "each", per: [450, 12, 17, 60], def: 1 },
  { n: "Smoothie", k: ["smoothie", "acai"], u: "each", per: [350, 8, 6, 65], def: 1 },
  { n: "Gatorade", k: ["gatorade", "powerade", "sports drink"], u: "each", per: [140, 0, 0, 36], def: 1 },
  { n: "Soda", k: ["soda", "coke", "sprite", "dr pepper", "pepsi"], u: "each", per: [150, 0, 0, 39], def: 1 },
  { n: "Juice", k: ["juice"], u: "cup", per: [110, 1, 0, 26], def: 1 },
  { n: "Beer", k: ["beer"], u: "each", per: [150, 1.5, 0, 13], def: 1 },
];
const WORD_NUM = { a: 1, an: 1, one: 1, single: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  couple: 2, pair: 2, few: 3, several: 3, half: 0.5, dozen: 12, "a dozen": 12, "a couple": 2, "a few": 3, "half a": 0.5 };
const UNIT_ALIASES = [
  [/^(oz|ounces?|onces?)$/, "oz"], [/^(lbs?|pounds?)$/, "lb"], [/^(g|grams?|gr)$/, "g"], [/^(kg|kilos?)$/, "kg"],
  [/^(cups?|c)$/, "cup"], [/^(tbsps?|tablespoons?|tbs)$/, "tbsp"], [/^(tsps?|teaspoons?)$/, "tsp"],
  [/^(scoops?)$/, "scoop"], [/^(slices?|strips?)$/, "slice"],
  [/^(cans?|bottles?|bars?|pieces?|pcs?|servings?|each|packs?|packets?|cartons?|containers?|bowls?|plates?|eggs?|cakes?|shakes?|sticks?|links?|patt(y|ies)|breasts?|fillets?|filets?|steaks?|thighs?|wings?)$/, "count"],
];
const QL_FILLER = new Set(["i", "i've", "ive", "today", "for", "ate", "eat", "had", "have", "also", "then", "breakfast", "lunch", "dinner", "snack", "snacks", "meal", "some", "a", "an", "the", "of", "my", "post", "pre", "workout", "pre-workout", "and", "on", "at", "in", "after", "before", "morning", "night", "tonight", "lol", "just", "like", "about", "around", "big", "small", "large", "medium"]);
const unitOf = (w) => { for (const [re, u] of UNIT_ALIASES) if (re.test(w)) return u; return null; };
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const fmtQty = (n) => (Math.round(n * 10) / 10).toString();

/* "16-ounce steak, 6 eggs, a couple Nurri shakes, rice cakes" → itemized macros + totals */
function analyzeFoods(text) {
  const clean = (text || "").toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/(\d)\s*-\s*(?=[a-z])/g, "$1 ")           /* 16-ounce → 16 ounce */
    .replace(/(\d)(oz|g|lbs?|kg|c)\b/g, "$1 $2")      /* 16oz → 16 oz */
    .replace(/½/g, " 0.5").replace(/¼/g, " 0.25").replace(/¾/g, " 0.75")
    .replace(/(\d+)\s*\/\s*(\d+)/g, (m, a, b) => String(+a / +b));
  const segs = clean.split(/[,;\n•]|\.\s|\band\b|\bwith\b|\bplus\b|\+|&(?![a-z])/).map((s) => s.trim()).filter(Boolean);
  const items = [], unknown = [];
  segs.forEach((raw) => {
    const seg = " " + raw.replace(/[^a-z0-9.&' ]/g, " ").replace(/\s+/g, " ") + " ";
    if (!/[a-z]{2,}/.test(seg)) return;
    if (seg.trim().split(" ").every((w) => QL_FILLER.has(w) || /^\d/.test(w))) return;
    let best = null, bestScore = 0, bestKw = "";
    FOOD_DB.forEach((e) => e.k.forEach((kw) => {
      const re = new RegExp(`\\b${esc(kw)}(e?s|ies)?\\b`);
      if (re.test(seg)) { const sc = kw.length + (e.brand ? 100 : 0); if (sc > bestScore) { best = e; bestScore = sc; bestKw = kw; } }
    }));
    if (!best) { unknown.push(raw.trim()); return; }
    /* amount: first number (or number word) in the segment, with an optional unit right after it */
    let n = null, unit = null;
    const m = seg.match(/(\d+(?:\.\d+)?)\s*([a-z]+)?/);
    if (m) { n = parseFloat(m[1]); unit = m[2] ? unitOf(m[2]) : null; }
    else {
      const wm = seg.match(/\b(a dozen|a couple|a few|half a|an?|one|single|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|couple|pair|few|several|half|dozen)\b(?:\s+of)?\s+([a-z]+)?/);
      if (wm) { n = WORD_NUM[wm[1]]; unit = wm[2] ? unitOf(wm[2]) : null; }
    }
    let servings, assumed = false;
    const plural = new RegExp(`\\b${esc(bestKw)}(e?s|ies)\\b`).test(seg);
    if (n == null) {
      servings = best.u === "each" && plural ? Math.max(2, best.def) : best.def; assumed = true;
    } else if (unit === "lb") servings = best.u === "oz" ? n * 16 : n * best.def;
    else if (unit === "kg") servings = best.u === "oz" ? n * 35.27 : n * best.def;
    else if (unit === "g") servings = best.u === "oz" ? n / 28.35 : best.u === "cup" ? n / 180 : best.u === "tbsp" ? n / 16 : n / 100 * best.def;
    else if (unit === "oz") servings = best.u === "oz" ? n : best.u === "cup" ? n / 8 : best.u === "each" ? n / 12 * 1 : n;
    else if (unit === "tsp") servings = best.u === "tbsp" ? n / 3 : n / 3;
    else if (unit && unit === best.u) servings = n;
    else if (best.u === "oz") servings = n <= 4 ? n * best.def : n; /* "2 chicken breasts" → 2 portions; "16 steak" → 16 oz */
    else servings = n;
    if (!(servings > 0)) { servings = best.def; assumed = true; }
    const unitLabel = best.u === "each" ? "" : best.u === "scoop" ? (servings === 1 ? " scoop" : " scoops") : ` ${best.u}`;
    const [c0, p0, f0, cb0] = best.per;
    items.push({
      text: raw.trim(), name: best.n, qty: `${fmtQty(servings)}${unitLabel}`, assumed,
      cal: Math.round(c0 * servings), p: Math.round(p0 * servings), f: Math.round(f0 * servings), c: Math.round(cb0 * servings),
    });
  });
  const total = items.reduce((a, x) => ({ cal: a.cal + x.cal, p: a.p + x.p, f: a.f + x.f, c: a.c + x.c }), { cal: 0, p: 0, f: 0, c: 0 });
  return { items, unknown, total };
}
function estimateMacrosLocal(text) {
  const { items, total } = analyzeFoods(text);
  if (!items.length) return { cal: 450, p: 30, f: 15, c: 45, rough: true };
  return total;
}

/* ---------- match "what I did" text against a checklist ----------
   returns { [id]: "done" | "missed" } for every item the text mentions */
const QL_STOP = new Set(["the", "and", "with", "for", "every", "each", "day", "days", "set", "sets", "rep", "reps", "workout", "session", "beginning", "end", "except", "pick", "any", "your", "minute", "minutes", "min", "mins", "hit", "get", "got", "did", "done", "today", "solo", "first", "exercise", "leg", "legs", "make", "keep", "stay"]);
const QL_SYN = [[/\bdb\b|\bdumbell/g, "dumbbell"], [/\bbb\b/g, "barbell"], [/\bkb\b/g, "kettlebell"], [/\bohp\b/g, "overhead press"], [/\brdl\b/g, "romanian deadlift"], [/\bpull ?ups?\b/g, "pull up"], [/\bpush ?ups?\b/g, "push up"], [/\bsit ?ups?\b/g, "sit up"], [/\babs?\b|\bcore\b/g, "abs"],
  [/\b(ran|run|running|jog|jogged|jogging|mile|miles|treadmill|stairs?|stairmaster|stepper|bike|biked|cycling|rowed|rowing|incline walk|walked)\b/g, "$1 cardio"]];
const qlNorm = (s) => { let t = " " + (s || "").toLowerCase().replace(/[–—]/g, " ").replace(/[^a-z0-9' ]/g, " ") + " "; QL_SYN.forEach(([re, to]) => { t = t.replace(re, to); }); return t.replace(/\s+/g, " "); };
const qlWords = (label) => [...new Set(qlNorm(label.replace(/\(.*?\)/g, "").split(/—| - |:/)[0]).split(" ").filter((w) => w.length >= 3 && !QL_STOP.has(w) && !/^\d/.test(w)))];
const QL_GENERIC = new Set(["press", "fly", "flys", "flye", "flyes", "raise", "raises", "curl", "curls", "row", "rows", "extension", "extensions", "pushdown", "pull", "push", "lift", "station", "circuit", "machine", "cable", "dumbbell", "barbell", "kettlebell", "incline", "decline", "seated", "standing"]);
const QL_NEG = /\b(didn'?t|did not|don'?t|skip(ped|s)?|miss(ed)?|no|not|never|forgot|couldn'?t|could not|wasn'?t|failed|none|haven'?t|nope|zero|except|besides|minus|other than)\b/;
const QL_POS = /\b(did|hit|got|made|ran|finished|completed|crushed|went|done|yes)\b/;
const QL_ALL = /\b(everything|all of (it|them)|all my|whole (workout|thing|list)|full workout|completed it all|did it all|hit (them )?all|all done|all good)\b/;
const qlWordHit = (w, segWords) => segWords.some((sw) => sw === w || sw === w + "s" || w === sw + "s" || (w.length >= 4 && sw.startsWith(w)) || (w.length >= 5 && sw.length >= 4 && (sw.startsWith(w.slice(0, 5)) || w.startsWith(sw.slice(0, 5)))));
function matchChecklist(text, items) {
  const out = {};
  const t = (text || "").trim();
  if (!t) return out;
  /* split into clauses; a clause with no verb of its own inherits the previous clause's yes/no */
  const segs = [];
  t.split(/[,;\n•.]|\bbut\b|\bthen\b|\balso\b/i).forEach((chunk) => {
    let prevNeg = false;
    chunk.split(/\band\b|&/i).forEach((part, i) => {
      const n = qlNorm(part);
      if (!n.trim()) return;
      const neg = QL_NEG.test(n) ? true : QL_POS.test(n) ? false : (i > 0 ? prevNeg : false);
      prevNeg = neg;
      segs.push({ n, neg });
    });
  });
  const allDone = QL_ALL.test(qlNorm(t));
  const wordsOf = items.map((it) => qlWords(it.label));
  const df = {};
  wordsOf.forEach((ws) => ws.forEach((w) => { df[w] = (df[w] || 0) + 1; }));
  items.forEach((it, idx) => {
    const words = wordsOf[idx];
    if (!words.length) return;
    /* "T-bar or chest-supported row" — either option counts, so score each one on its own too */
    const alts = [words, ...String(it.label).split(/\s+or\s+/i).filter((x, _, arr) => arr.length > 1).map((x) => qlWords(x)).filter((w) => w.length)];
    let hit = null, bestScore = 0;
    segs.forEach((seg) => {
      const segWords = seg.n.trim().split(" ");
      alts.forEach((ws) => {
        const found = ws.filter((w) => qlWordHit(w, segWords));
        if (!found.length) return;
        const frac = found.length / ws.length;
        const unique = found.some((w) => df[w] === 1 && w.length >= 4 && !QL_GENERIC.has(w));
        const ok = (frac >= 0.6 && (ws === words || found.length >= Math.min(2, ws.length))) || (unique && found.length >= 1);
        const score = frac + (unique ? 0.5 : 0);
        if (ok && score > bestScore) { bestScore = score; hit = seg; }
      });
    });
    if (hit) out[it.id] = hit.neg ? "missed" : "done";
    else if (allDone) out[it.id] = "done";
  });
  return out;
}

/* ---------- QUICK LOG — type your day, get it ready for your coach ---------- */
const QL_COPY = {
  fuel: { title: "Quick log · what I ate", ph: "Type everything you ate — e.g. 16 oz steak, 6 eggs, a couple Nurri protein shakes, 4 rice cakes",
    hint: "Separate foods with commas or new lines. Amounts like 16 oz, 2 cups, 3 eggs, a couple… make it more accurate." },
  train: { title: "Quick log · my workout", ph: "Type what you did — e.g. incline DB press 4×10 at 70s, bench 4×8 at 185, skipped cable fly, ran 1 mile",
    hint: "Mention each exercise you did — or say “skipped” / “didn't” for ones you missed. “Did everything” checks off the whole day." },
  track: { title: "Quick log · my commitments", ph: "Type how your commitments went — e.g. hit my protein, got 10k steps, didn't get to bed by 10:30",
    hint: "Name each commitment and whether you did it. “didn't”, “missed”, or “skipped” marks it not done." },
};
const dayLabelOf = (dk) => {
  const today = localKey(new Date());
  if (dk === today) return "Today";
  return new Date(dk + "T12:00:00").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};
function QuickLog({ kind, dk, value, onSave, items = [], isChecked, onApply, target, phone, planLine }) {
  const C = QL_COPY[kind];
  const [txt, setTxt] = useState(value || "");
  const [copied, setCopied] = useState(false);
  const [applied, setApplied] = useState(false);
  const saveT = useRef(null);
  const lastSaved = useRef(value || "");
  useEffect(() => { setTxt(value || ""); lastSaved.current = value || ""; setApplied(false); }, [dk, value]);
  const save = (v) => { if (v.trim() !== (lastSaved.current || "").trim()) { lastSaved.current = v; onSave(v.trim()); } };
  const typed = useRef(false);
  const change = (v) => { typed.current = true; setTxt(v); setApplied(false); clearTimeout(saveT.current); saveT.current = setTimeout(() => save(v), 600); };
  useEffect(() => () => clearTimeout(saveT.current), []);

  /* voice, Claude-style: tap the mic, a live waveform + running transcript show while you talk,
     then the words drop into the box when you stop (Chrome, Edge, Safari) */
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const [listening, setListening] = useState(false);
  const [micErr, setMicErr] = useState("");
  const [live, setLive] = useState("");
  const [levels, setLevels] = useState(() => Array(56).fill(0));
  const rec = useRef(null), wantOn = useRef(false), txtRef = useRef(txt);
  const doneText = useRef(""), instFinal = useRef(""), liveRef = useRef("");
  const audio = useRef({}), speaking = useRef(false), raf = useRef(0);
  txtRef.current = txt;
  const tidy = (said) => (kind === "fuel" ? said.replace(/\b(?!(?:and|with|plus|of|about|like|maybe|around|or)\b)([a-z]+)\s+(?=\d)/gi, "$1, ") : said); /* "steak 6 eggs" -> "steak, 6 eggs" */
  const stopWave = () => {
    cancelAnimationFrame(raf.current);
    const a = audio.current;
    try { a.stream && a.stream.getTracks().forEach((t) => t.stop()); } catch (x) {}
    try { a.ctx && a.ctx.close(); } catch (x) {}
    audio.current = {};
    setLevels(Array(56).fill(0));
  };
  const startWave = async () => {
    let analyser = null, buf = null;
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
    if (!iOS && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!wantOn.current) { stream.getTracks().forEach((t) => t.stop()); return; }
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const srcN = ctx.createMediaStreamSource(stream);
        analyser = ctx.createAnalyser(); analyser.fftSize = 512; srcN.connect(analyser);
        buf = new Uint8Array(analyser.fftSize);
        audio.current = { stream, ctx };
      } catch (x) { analyser = null; }
    }
    let last = 0;
    const tick = (t) => {
      if (!wantOn.current) return;
      if (t - last > 70) {
        last = t;
        let lv;
        if (analyser) {
          analyser.getByteTimeDomainData(buf);
          let sum = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; sum += v * v; }
          lv = Math.min(1, Math.sqrt(sum / buf.length) * 5.5);
        } else lv = speaking.current ? 0.25 + Math.random() * 0.75 : 0;
        setLevels((L) => [...L.slice(1), lv < 0.06 ? 0 : lv]);
      }
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  };
  const joinTo = (t, add) => { t = t.trim(); add = add.trim(); if (!add) return t; return t ? t + (/[,.;\n]$/.test(t) ? " " : kind === "fuel" ? ", " : ". ") + add : add; };
  const startMic = () => {
    if (!SR) { setMicErr("Voice typing isn't available in this browser — try Chrome or Safari, or use your keyboard's mic."); return; }
    setMicErr(""); setLive(""); liveRef.current = ""; doneText.current = ""; instFinal.current = "";
    const r = new SR();
    r.lang = navigator.language || "en-US"; r.continuous = true; r.interimResults = true; try { r.maxAlternatives = 1; } catch (x) {}
    r.onresult = (e) => {
      let fin = "", interim = "";
      for (let i = 0; i < e.results.length; i++) { const t = e.results[i][0].transcript; if (e.results[i].isFinal) fin += t + " "; else interim += t; }
      instFinal.current = fin;
      const all = `${doneText.current} ${fin} ${interim}`.replace(/\s+/g, " ").trim();
      liveRef.current = all; setLive(all);
    };
    r.onsoundstart = r.onspeechstart = () => { speaking.current = true; };
    r.onsoundend = r.onspeechend = () => { speaking.current = false; };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { setMicErr("Microphone is blocked — allow mic access for this site in your browser settings."); wantOn.current = false; }
      else if (e.error !== "no-speech" && e.error !== "aborted") setMicErr("Voice paused — tap the mic to keep going.");
    };
    r.onend = () => {
      doneText.current = `${doneText.current} ${instFinal.current}`.replace(/\s+/g, " ").trim(); instFinal.current = "";
      if (wantOn.current) { try { r.start(); return; } catch (x) {} }
      finishMic();
    };
    rec.current = r; wantOn.current = true;
    try { r.start(); setListening(true); startWave(); } catch (x) { wantOn.current = false; setMicErr("Couldn't start the mic — try again."); }
  };
  const finishMic = () => {
    wantOn.current = false; stopWave(); setListening(false);
    const said = liveRef.current.trim();
    if (said) { const v = joinTo(txtRef.current, tidy(said)); change(v); save(v); }
    liveRef.current = ""; setLive("");
  };
  const stopMic = () => { wantOn.current = false; try { rec.current && rec.current.stop(); } catch (x) { finishMic(); } setTimeout(() => { if (liveRef.current || audio.current.ctx) finishMic(); }, 900); };
  const cancelMic = () => { liveRef.current = ""; setLive(""); wantOn.current = false; try { rec.current && rec.current.abort(); } catch (x) {} stopWave(); setListening(false); };
  useEffect(() => () => { wantOn.current = false; try { rec.current && rec.current.abort(); } catch (x) {} stopWave(); }, []);
  useEffect(() => { if (wantOn.current) cancelMic(); }, [dk]);

  const food = kind === "fuel" ? analyzeFoods(txt) : null;
  const matches = kind !== "fuel" ? matchChecklist(txt, items) : {};
  const itemsKey = items.map((it) => it.id).join("|");
  const prevItems = useRef(null);
  useEffect(() => {
    const prev = prevItems.current; prevItems.current = `${dk}#${itemsKey}`;
    if (prev == null || prev === `${dk}#${itemsKey}` || !prev.startsWith(`${dk}#`) || !onApply || kind === "fuel" || !txt.trim()) return;
    const nm = Object.fromEntries(Object.entries(matches).filter(([id]) => !(id in manual)));
    if (Object.keys(nm).length) onApply(nm);
  }, [itemsKey, dk]);
  /* tap any row to check / uncheck it yourself — that wins over what the note says, and it saves to the same
     checklist the workout day / commitment uses, so it shows up checked there too */
  const [manual, setManual] = useState({});
  useEffect(() => { setManual({}); }, [dk]);
  const noteMatches = Object.fromEntries(Object.entries(matches).filter(([id]) => !(id in manual)));
  const statusOf = (it) => (it.id in manual ? (manual[it.id] ? "done" : null) : matches[it.id] || (isChecked && isChecked(it.id) ? "done" : null));
  const pendingApply = kind !== "fuel" && items.some((it) => noteMatches[it.id] && (noteMatches[it.id] === "done") !== !!(isChecked && isChecked(it.id)));
  /* what you type (or say) checks things off on its own a moment after you stop */
  useEffect(() => {
    if (!typed.current || kind === "fuel" || !onApply || !pendingApply) return;
    const t = setTimeout(() => { onApply(noteMatches); }, 700);
    return () => clearTimeout(t);
  }, [txt]);
  useEffect(() => { typed.current = false; }, [dk]);
  const toggleItem = (it) => {
    const next = statusOf(it) !== "done";
    setManual((m) => ({ ...m, [it.id]: next }));
    onApply && onApply({ [it.id]: next ? "done" : "missed" });
  };
  const dayName = dayLabelOf(dk);
  const dateStr = new Date(dk + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });

  const message = (() => {
    const head = kind === "fuel" ? "MEALS" : kind === "train" ? "WORKOUT" : "COMMITMENTS";
    const L = [`PDray Performance — ${head} · ${dateStr}`, ""];
    if (kind === "fuel") {
      if (food.items.length) {
        food.items.forEach((x) => L.push(`• ${x.text} — ${x.cal} cal · ${x.p}P / ${x.c}C / ${x.f}F`));
        L.push("", `TOTAL ≈ ${food.total.cal} cal · ${food.total.p}g protein · ${food.total.c}g carbs · ${food.total.f}g fat`);
        if (target && target.cal) L.push(`Target: ${target.cal} cal${target.p ? ` · ${target.p}g protein` : ""}`);
      }
      if (food.unknown.length) L.push("", `Also ate: ${food.unknown.join(", ")}`);
      if (planLine) L.push("", planLine);
    } else {
      if (items.length) {
        const done = items.filter((it) => statusOf(it) === "done").length;
        L.push(`${done}/${items.length} done`);
        items.forEach((it) => { const s = statusOf(it); L.push(`${s === "done" ? "✅" : "❌"} ${it.label}`); });
      }
      if (txt.trim()) L.push("", `Notes: ${txt.trim()}`);
    }
    return L.join("\n");
  })();
  const hasContent = txt.trim().length > 0;
  const num = (phone || "").replace(/[^+\d]/g, "");
  const send = () => { save(txt); window.location.href = `sms:${num}${/iPhone|iPad|Mac/.test(navigator.userAgent) ? "&" : "?"}body=${encodeURIComponent(message)}`; };
  const copy = async () => { save(txt); try { await navigator.clipboard.writeText(message); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch (e) {} };
  const cell = { ...fontMono, fontSize: 12, color: PAPER, textAlign: "right", whiteSpace: "nowrap", padding: "7px 0 7px 8px" };
  const pct = (a, b) => (b ? Math.min(100, Math.round((a / b) * 100)) : 0);

  return (
    <Card style={{ borderColor: hasContent ? "rgba(232,64,47,0.45)" : LINE }}>
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{C.title}</Eyebrow>
        <span style={{ ...fontBody, color: PAPER, fontSize: 12, fontWeight: 600, background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 99, padding: "3px 10px", whiteSpace: "nowrap" }}>{dayName}</span>
      </div>
      {listening ? (
        <div style={{ marginTop: 12, background: SURFACE2, border: `1px solid ${RED}`, borderRadius: 16, padding: "12px 12px 10px" }} className="pd-voice">
          <div style={{ ...fontBody, fontStyle: "italic", color: live ? PAPER : MUTED, fontSize: 15, lineHeight: 1.5, minHeight: 46, maxHeight: 140, overflowY: "auto", padding: "0 4px", whiteSpace: "pre-wrap" }}>
            {live || (kind === "fuel" ? "Say what you ate…" : kind === "train" ? "Say what you did…" : "Say how your commitments went…")}
          </div>
          <div className="flex items-center gap-2" style={{ marginTop: 10 }}>
            <button type="button" onClick={cancelMic} aria-label="Cancel voice typing" title="Cancel"
              style={{ width: 32, height: 32, borderRadius: 99, border: "none", background: "transparent", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <X size={18} color={MUTED} />
            </button>
            <div aria-hidden="true" style={{ flex: 1, height: 32, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 2, overflow: "hidden", minWidth: 0 }}>
              {levels.map((lv, i) => (
                <span key={i} style={{ width: 2.5, flexShrink: 0, borderRadius: 2, background: PAPER, opacity: lv ? 0.85 : 0.45, height: lv ? Math.max(6, Math.round(lv * 28)) : 2.5, transition: "height .07s linear" }} />
              ))}
            </div>
            <button type="button" onClick={stopMic} aria-label="Stop voice typing" title="Stop — put it in the box"
              style={{ width: 36, height: 36, borderRadius: 10, border: `1.5px solid ${LINE}`, background: SURFACE, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <span style={{ width: 12, height: 12, borderRadius: 3, background: PAPER }} />
            </button>
            <button type="button" onClick={stopMic} aria-label="Add to log" title="Add to log"
              style={{ width: 36, height: 36, borderRadius: 10, border: "none", background: SATIN, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <ArrowUp size={18} strokeWidth={2.5} />
            </button>
          </div>
        </div>
      ) : (
        <div style={{ position: "relative", marginTop: 12 }}>
          <textarea value={txt} onChange={(e) => change(e.target.value)} onBlur={() => save(txt)} placeholder={C.ph} aria-label={C.title}
            style={{ ...inputStyle, minHeight: 84, resize: "vertical", fontSize: 15, lineHeight: 1.5, paddingRight: 54 }} />
          <button type="button" onClick={startMic} aria-label="Say it instead of typing" title="Say it instead of typing"
            style={{ position: "absolute", right: 8, bottom: 10, width: 38, height: 38, borderRadius: 99, border: `1px solid ${LINE}`, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", background: SURFACE2 }}>
            <Mic size={18} color={RED} />
          </button>
        </div>
      )}
      {micErr && <p style={{ ...fontBody, color: MUTED, fontSize: 12, margin: "6px 0 0" }}>{micErr}</p>}
      {!hasContent && !listening && <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, lineHeight: 1.5, margin: "8px 0 0" }}>{C.hint} Or tap the mic and just say it.</p>}

      {/* fuel — instant macro breakdown */}
      {kind === "fuel" && hasContent && (
        <div style={{ marginTop: 12 }}>
          {food.items.length > 0 && (
            <>
              <div className="grid grid-cols-4 gap-2">
                {[["Calories", food.total.cal, target && target.cal, ""], ["Protein", food.total.p, target && target.p, "g"], ["Carbs", food.total.c, null, "g"], ["Fat", food.total.f, null, "g"]].map(([l, v, tg, u]) => (
                  <div key={l} style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: "10px 6px", textAlign: "center" }}>
                    <div style={{ ...fontDisplay, fontWeight: 700, color: l === "Calories" ? PAPER : RED, fontSize: l === "Calories" ? 24 : 22, lineHeight: 1 }}>{v.toLocaleString()}<span style={{ fontSize: 13 }}>{u}</span></div>
                    <div style={{ ...fontBody, color: PAPER, fontSize: 11.5, fontWeight: 600, marginTop: 5 }}>{l}</div>
                    {tg ? <div style={{ ...fontBody, color: v >= tg * 0.95 ? GREEN : MUTED, fontSize: 10.5, marginTop: 2 }}>of {tg.toLocaleString()}{u}</div> : null}
                  </div>
                ))}
              </div>
              {target && target.cal ? (
                <div style={{ height: 6, background: SURFACE2, borderRadius: 99, marginTop: 10, overflow: "hidden" }}>
                  <div style={{ width: `${pct(food.total.cal, target.cal)}%`, height: "100%", background: food.total.cal > target.cal * 1.05 ? SATIN : GREEN, borderRadius: 99, transition: "width .2s" }} />
                </div>
              ) : null}
              <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 10 }}>
                <thead><tr>
                  <th style={{ ...fontBody, color: MUTED, fontSize: 11, fontWeight: 600, textAlign: "left", paddingBottom: 4 }}>Food</th>
                  {["Cal", "P", "C", "F"].map((h) => <th key={h} style={{ ...fontBody, color: MUTED, fontSize: 11, fontWeight: 600, textAlign: "right", paddingBottom: 4 }}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {food.items.map((x, i) => (
                    <tr key={i} style={{ borderTop: `1px solid ${LINE}` }}>
                      <td style={{ ...fontBody, fontSize: 13, color: PAPER, padding: "7px 0", lineHeight: 1.3 }}>
                        {x.name} <span style={{ color: MUTED, fontSize: 12 }}>· {x.qty}{x.assumed ? " (assumed)" : ""}</span>
                      </td>
                      <td style={cell}>{x.cal}</td><td style={cell}>{x.p}</td><td style={cell}>{x.c}</td><td style={cell}>{x.f}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {food.unknown.length > 0 && (
            <p style={{ ...fontBody, color: MUTED, fontSize: 12, lineHeight: 1.5, margin: "8px 0 0" }}>
              Not counted: <span style={{ color: PAPER }}>{food.unknown.join(", ")}</span> — try a common name with an amount (e.g. “1 cup rice”).
            </p>
          )}
          <p style={{ ...fontBody, color: MUTED, fontSize: 11, margin: "6px 0 0" }}>Estimates from typical cooked portions — close enough to track, not lab-exact.</p>
        </div>
      )}

      {/* train / track — what the text says you did */}
      {kind !== "fuel" && items.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div className="space-y-1">
            {items.map((it) => {
              const m = it.id in manual ? null : matches[it.id]; const s = statusOf(it);
              return (
                <button type="button" key={it.id} onClick={() => toggleItem(it)} aria-pressed={s === "done"} title={s === "done" ? "Tap to uncheck" : "Tap to check off"}
                  className="flex items-center gap-2 w-full" style={{ ...fontBody, fontSize: 13, color: s ? PAPER : MUTED, padding: "5px 0", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}>
                  {s === "done" ? <Check size={15} color={GREEN} strokeWidth={3} /> : s === "missed" || m === "missed" ? <X size={15} color={RED} strokeWidth={3} /> : <span style={{ width: 15, height: 15, border: `1.5px solid ${LINE}`, borderRadius: 4, display: "inline-block", flexShrink: 0 }} />}
                  <span style={{ flex: 1, minWidth: 0 }}>{it.label}</span>
                  {m && <span style={{ ...fontBody, fontSize: 10.5, color: m === "done" ? GREEN : RED, fontWeight: 600 }}>{m === "done" ? "from your note" : "not done"}</span>}
                </button>
              );
            })}
          </div>
          {pendingApply && onApply && (
            <div style={{ marginTop: 10 }}>
              <Btn variant="ghost" onClick={() => { onApply(noteMatches); setApplied(true); }}><Check size={14} color={GREEN} /> Check these off</Btn>
            </div>
          )}
          {applied && !pendingApply && <p style={{ ...fontBody, color: GREEN, fontSize: 12, margin: "8px 0 0" }}>Checklist updated ✓</p>}
        </div>
      )}

      {hasContent && (
        <div style={{ marginTop: 14, borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
          <div style={{ ...fontBody, color: MUTED, fontSize: 11.5, fontWeight: 600, marginBottom: 6 }}>Ready to send to your coach</div>
          <pre style={{ ...fontBody, whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: 1.5, color: PAPER, background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px", margin: 0, maxHeight: 220, overflowY: "auto" }}>{message}</pre>
          <div className="flex items-center gap-2 flex-wrap" style={{ marginTop: 10 }}>
            <Btn onClick={send}><MessageCircle size={14} /> Text my coach</Btn>
            <Btn variant="ghost" onClick={copy}>{copied ? <Check size={14} color={GREEN} /> : <ClipboardList size={14} />} {copied ? "Copied" : "Copy"}</Btn>
          </div>
        </div>
      )}
    </Card>
  );
}

/* log what you actually ate for a meal — with auto macro estimate */
function MealSwap({ note, onSave, onClear }) {
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState("");
  const [busy, setBusy] = useState(false);
  const estimate = async () => {
    const t = txt.trim();
    if (!t) return;
    setBusy(true);
    let m = null;
    try {
      const raw = await askClaude([{ role: "user", content: `Estimate total calories and macros for this meal: "${t}". Respond ONLY with JSON like {"cal":520,"protein":42,"fat":18,"carbs":45} — integers, nothing else.` }], 200);
      const j = JSON.parse(raw.replace(/```json|```/g, "").match(/\{[\s\S]*\}/)[0]);
      if (j && j.cal > 0) m = { cal: Math.round(j.cal), p: Math.round(j.protein), f: Math.round(j.fat), c: Math.round(j.carbs) };
    } catch { /* built-in estimator takes over */ }
    if (!m) m = estimateMacrosLocal(t);
    onSave({ text: t, cal: m.cal, p: m.p, f: m.f, c: m.c });
    setTxt(""); setOpen(false); setBusy(false);
  };
  if (note) return (
    <div className="mt-2" style={{ border: `1px solid ${GREEN}`, background: "rgba(22,163,74,0.08)", borderRadius: 8, padding: "8px 10px" }}>
      <div className="flex items-start justify-between gap-2">
        <div style={{ minWidth: 0 }}>
          <div style={{ ...fontBody, color: PAPER, fontSize: 12, fontWeight: 600 }}>Ate instead: <span style={{ fontWeight: 400 }}>{note.text}</span></div>
          <div style={{ ...fontMono, color: GREEN, fontSize: 11, marginTop: 2 }}>≈ {note.cal} cal · {note.p}P / {note.f}F / {note.c}C (estimate)</div>
        </div>
        <button onClick={onClear} aria-label="Remove swapped meal" style={{ background: "none", border: "none", cursor: "pointer", flexShrink: 0, padding: 2 }}>
          <X size={13} color={MUTED} />
        </button>
      </div>
    </div>
  );
  return (
    <div className="mt-2">
      {open ? (
        <div className="space-y-2">
          <textarea style={{ ...inputStyle, minHeight: 54, resize: "vertical" }} placeholder="What did you actually eat? e.g. 8 oz steak, 1 cup rice, salad with olive oil"
            value={txt} onChange={(e) => setTxt(e.target.value)} />
          <div className="flex items-center gap-2 flex-wrap">
            <Btn onClick={estimate} disabled={busy || !txt.trim()}>
              {busy ? <RefreshCw size={13} className="animate-spin" /> : <Sparkles size={13} />} {busy ? "Estimating…" : "Estimate macros & save"}
            </Btn>
            <Btn variant="ghost" onClick={() => { setOpen(false); setTxt(""); }}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <button onClick={() => setOpen(true)}
          style={{ ...fontDisplay, color: MUTED, fontSize: 10, letterSpacing: "0.12em", background: "none", border: `1px dashed ${LINE}`, borderRadius: 7, padding: "5px 9px", cursor: "pointer" }} className="uppercase">
          Ate something different? Log it
        </button>
      )}
    </div>
  );
}

/* small save-on-blur note field — flows into the coach check-in */
function NoteBox({ label, placeholder, value, onSave, compact }) {
  const [txt, setTxt] = useState(value || "");
  useEffect(() => { setTxt(value || ""); }, [value]);
  return (
    <div className={compact ? "mt-2" : "mt-3"}>
      {label && <div style={{ ...fontDisplay, color: MUTED, fontSize: 10, letterSpacing: "0.14em", marginBottom: 5 }} className="uppercase">{label}</div>}
      <textarea style={{ ...inputStyle, minHeight: compact ? 40 : 64, resize: "vertical" }} placeholder={placeholder}
        value={txt} onChange={(e) => setTxt(e.target.value)} onBlur={() => onSave(txt.trim())} />
      {(value || "").trim() ? (
        <div style={{ ...fontBody, color: GREEN, fontSize: 10.5, marginTop: 3 }}>Saved — this goes into your coach check-in ✓</div>
      ) : null}
    </div>
  );
}

/* compact per-exercise note — collapsed to a "+ note" chip until used */
function RowNote({ value, onSave, placeholder }) {
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState(value || "");
  useEffect(() => { setTxt(value || ""); }, [value]);
  if (!open && !(value || "").trim()) return (
    <button onClick={() => setOpen(true)}
      style={{ ...fontDisplay, color: MUTED, fontSize: 9.5, letterSpacing: "0.12em", background: "none", border: `1px dashed ${LINE}`, borderRadius: 6, padding: "3px 8px", cursor: "pointer", marginTop: 6 }} className="uppercase">
      + What I actually did
    </button>
  );
  return (
    <div className="mt-2">
      <textarea style={{ ...inputStyle, minHeight: 38, resize: "vertical", fontSize: 12, padding: "7px 9px" }}
        placeholder={placeholder || "What you actually did — e.g. used dumbbells instead, 4×10 at 60 lb"}
        value={txt} onChange={(e) => setTxt(e.target.value)}
        onBlur={() => { onSave(txt.trim()); if (!txt.trim()) setOpen(false); }} />
      {(value || "").trim() ? (
        <div style={{ ...fontBody, color: GREEN, fontSize: 10, marginTop: 2 }}>Saved — goes to your coach ✓</div>
      ) : null}
    </div>
  );
}

/* ---------- trainer-only: client intake questionnaire ---------- */
const INTAKE_SECTIONS = [
  ["1 · Basics", [
    "Full name, age, and best way to reach you?",
    "Emergency contact (name + number)?",
  ]],
  ["2 · Health & injuries", [
    "Do you have a bone or joint problem that could be made worse by exercise?",
    "Any surgeries, or anything else medical I should know about?",
    "Any current aches, pains, or injuries — even small ones you \"just live with\"?",
    "Any past injuries that still affect how you move (bad knee, tweaky shoulder, low back)?",
  ]],
  ["3 · Goals (the important part)", [
    "What's your #1 goal in the next 3-6 months? Describe it in your own words.",
    "Why does that goal matter to you right now? What would be different if you hit it?",
    "Is there a date or event driving this (wedding, competition, summer, doctor's warning)?",
  ]],
  ["4 · Training history", [
    "What does your exercise look like right now, in a typical week?",
    "What have you tried before (gym, classes, sports, other trainers)?",
    "If you stopped before — what made you stop?",
  ]],
  ["5 · Lifestyle", [
    "What's your job like — desk, on your feet, physical?",
    "How many hours of sleep do you actually get most nights?",
    "Stress level lately, 1-10?",
    "Describe a normal day of eating — no judgment, just the real version.",
    "Any foods you avoid, allergies, or dietary restrictions?",
    "Alcohol in a typical week?",
  ]],
  ["6 · Logistics", [
    "How many days per week can you realistically train? Which days/times?",
    "How long can sessions be? (30 / 45 / 60 min)",
    "Where will you train — gym, home, both? What equipment do you have?",
    "On a scale of 1-10, how ready are you to start right now? What would make it a 10?",
  ]],
];
function downloadIntakePdf(light, preview) {
  const img = preview === "image"; const L = img ? imgLine : pdfLine;
  const st = (img ? imgDoc : pdfDoc)("New Client Intake",
    "pdray / performance · Answer honestly — there are no wrong answers, and everything stays between us.", light);
  INTAKE_SECTIONS.forEach(([head, qs]) => {
    L(st, head.toUpperCase(), { red: true, bold: true, size: 12, gap: 4 });
    qs.forEach((q) => { L(st, q, { indent: true, bullet: true, gap: 2 }); st.y += 16; });
    st.y += 6;
  });
  L(st, "PHOTOS", { red: true, bold: true, size: 12, gap: 4 });
  L(st, "Send 3 photos when you're ready — front, back, and side (phone propped up, normal lighting, snug clothing). Tracking only — nobody sees them but you and me.", { indent: true, muted: true });
  if (img) return imgSave(st, "pd-client-intake");
  if (preview) return st.doc.output("bloburl");
  st.doc.save("pd-client-intake.pdf");
}

function TrainerResources() {
  const [light, setLight] = useState(true);
  const [prev, setPrev] = useState(null);
  return (
    <Card style={{ border: `1.5px dashed ${RED}` }}>
      <div className="flex items-center justify-between">
        <Eyebrow>Trainer only · Resources</Eyebrow>
        <Lock size={14} color={RED} />
      </div>
      <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8, lineHeight: 1.55 }}>
        Clients never see this card. Your onboarding kit: the intake questionnaire below, plus the Download PDF buttons on this tab double as program templates to send new clients.
      </p>
      <div className="mt-3 flex items-center gap-2 flex-wrap">
        <Btn onClick={() => downloadIntakePdf(light, false)}><Download size={14} /> Intake questionnaire</Btn>
        <Btn onClick={() => downloadIntakePdf(light, "image")}><ImageDown size={14} /> Save to Photos</Btn>
        <Btn variant="ghost" onClick={() => setPrev(downloadIntakePdf(light, true))}>Preview</Btn>
        <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
          {["White", "Dark"].map((m) => {
            const on = (m === "White") === light;
            return (
              <button key={m} onClick={() => setLight(m === "White")} className="uppercase"
                style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.1em", padding: "7px 12px", border: "none", cursor: "pointer", background: on ? SATIN : "transparent", color: on ? "#fff" : MUTED }}>
                {m}
              </button>
            );
          })}
        </div>
      </div>
      {prev && <PdfPreviewOverlay url={prev} title="Intake questionnaire" onClose={() => setPrev(null)} />}
    </Card>
  );
}

/* ---------- grocery list, parsed from the meal plan (MyCoach-style) ---------- */
function GroceryCard({ dietPlan }) {
  const items = (() => {
    const out = [];
    (dietPlan || "").split("\n").forEach((ln) => {
      const t = ln.trim();
      if (!/^meal \d/i.test(t)) return;
      const ci = t.indexOf(":");
      if (ci < 0) return;
      t.slice(ci + 1).replace(/\([^)]*\)/g, "").split(/,| and | with | \+ |·/).forEach((raw) => {
        const it = raw.trim().replace(/^[-–•\s]+|[.\s]+$/g, "");
        if (it.length > 2 && it.length < 60 && !out.some((x) => x.toLowerCase() === it.toLowerCase())) out.push(it);
      });
    });
    return out.slice(0, 40);
  })();
  const [got, setGot] = useState({});
  const [copied, setCopied] = useState(false);
  if (!items.length) return null;
  return (
    <Card>
      <div className="flex items-center justify-between">
        <Eyebrow>Grocery list</Eyebrow>
        <ClipboardList size={15} color={RED} />
      </div>
      <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 6 }}>Pulled straight from your meal plan — check items off as you shop.</p>
      <div className="mt-3" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "6px 14px" }}>
        {items.map((it) => (
          <button key={it} onClick={() => setGot({ ...got, [it]: !got[it] })} className="flex items-center gap-2 text-left"
            style={{ background: "none", border: "none", cursor: "pointer", padding: "3px 0" }}>
            <span style={{ width: 16, height: 16, borderRadius: 99, flexShrink: 0, border: `1.5px solid ${got[it] ? RED : LINE}`, background: got[it] ? SATIN : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
              {got[it] && <Check size={10} color="#fff" strokeWidth={3.5} />}
            </span>
            <span style={{ ...fontBody, color: got[it] ? MUTED : PAPER, fontSize: 12.5, textDecoration: got[it] ? "line-through" : "none" }}>{it}</span>
          </button>
        ))}
      </div>
      <div className="mt-3">
        <Btn variant="ghost" onClick={async () => { try { await navigator.clipboard.writeText(items.map((i) => `• ${i}`).join("\n")); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch {} }}>
          {copied ? <Check size={14} color={GREEN} /> : <ClipboardList size={14} />} {copied ? "Copied" : "Copy list"}
        </Btn>
      </div>
    </Card>
  );
}

/* ---------- weekly check-in (MyCoach-style scheduled form) ---------- */
function WeeklyCheckIn({ trainerPhone, profile }) {
  const K = "pt-web:pt:weekly-checkin";
  const [f, setF] = useState(() => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch { return {}; } });
  const up = (patch) => { const n = { ...f, ...patch }; setF(n); try { localStorage.setItem(K, JSON.stringify(n)); } catch {} };
  const selStyle = { ...inputStyle, width: "auto", padding: "8px 10px", fontSize: 12 };
  const scale = (key, label) => (
    <label key={key} className="flex items-center justify-between gap-2" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: "8px 12px" }}>
      <span style={{ ...fontBody, color: PAPER, fontSize: 12.5 }}>{label}</span>
      <select style={selStyle} value={f[key] || ""} onChange={(e) => up({ [key]: e.target.value })}>
        <option value="">—</option>
        {[1,2,3,4,5,6,7,8,9,10].map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );
  const send = () => {
    const lines = [
      `PDray Performance weekly check-in — ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
      f.weight ? `Weight: ${f.weight} lb` : null,
      f.sleep ? `Sleep: ${f.sleep} hrs/night` : null,
      f.energy ? `Energy: ${f.energy}/10` : null,
      f.stress ? `Stress: ${f.stress}/10` : null,
      f.hunger ? `Hunger: ${f.hunger}/10` : null,
      f.soreness ? `Soreness: ${f.soreness}/10` : null,
      f.win ? `Biggest win: ${f.win}` : null,
      f.struggle ? `Toughest part: ${f.struggle}` : null,
      profile.name?.trim() ? `— ${profile.name.trim()}` : null,
    ].filter(Boolean);
    window.location.href = `sms:${(trainerPhone || "").replace(/[^+\d]/g, "")}&body=${encodeURIComponent(lines.join("\n"))}`;
  };
  return (
    <Card>
      <div className="flex items-center justify-between">
        <Eyebrow>Weekly check-in</Eyebrow>
        <CheckSquare size={15} color={RED} />
      </div>
      <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 6, lineHeight: 1.5 }}>
        Once a week — usually Sunday. Fill it out and fire it to your coach; it's how the plan gets adjusted.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <input style={inputStyle} placeholder="Weight (lb)" inputMode="decimal" value={f.weight || ""} onChange={(e) => up({ weight: e.target.value })} />
        <input style={inputStyle} placeholder="Sleep (hrs/night)" inputMode="decimal" value={f.sleep || ""} onChange={(e) => up({ sleep: e.target.value })} />
      </div>
      <div className="mt-2 space-y-2">
        {scale("energy", "Energy this week")}
        {scale("stress", "Stress")}
        {scale("hunger", "Hunger")}
        {scale("soreness", "Soreness")}
      </div>
      <div className="mt-2 space-y-2">
        <input style={inputStyle} placeholder="Biggest win this week" value={f.win || ""} onChange={(e) => up({ win: e.target.value })} />
        <input style={inputStyle} placeholder="Toughest part this week" value={f.struggle || ""} onChange={(e) => up({ struggle: e.target.value })} />
      </div>
      <div className="mt-3">
        <Btn onClick={send} style={{ width: "100%", justifyContent: "center" }}><MessageCircle size={14} /> Text check-in to coach</Btn>
      </div>
    </Card>
  );
}

/* in-app PDF preview overlay — shows the PDF without downloading it */
function PdfPreviewOverlay({ url, title, onClose }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, []);
  return (
    <div onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 300, background: "rgba(0,0,0,0.74)", display: "flex", alignItems: "center", justifyContent: "center", padding: 8 }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: "min(1060px, 100%)", height: "94vh", background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 14, overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div className="flex items-center justify-between gap-2" style={{ padding: "10px 14px", borderBottom: `1px solid ${LINE}`, flexShrink: 0 }}>
          <span style={{ ...fontDisplay, color: PAPER, fontSize: 13, letterSpacing: "0.12em" }} className="uppercase">{title} — preview</span>
          <span className="flex items-center gap-2">
            <button onClick={() => window.open(url, "_blank")}
              style={{ ...fontDisplay, color: PAPER, fontSize: 10, letterSpacing: "0.1em", background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 8, padding: "6px 10px", cursor: "pointer" }} className="uppercase">
              Full screen
            </button>
            <button onClick={onClose} aria-label="Close preview" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 8, width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
              <X size={15} color={PAPER} />
            </button>
          </span>
        </div>
        <iframe title="PDF preview" src={url} style={{ border: "none", width: "100%", flex: 1, background: "#525659" }} />
      </div>
    </div>
  );
}

/* paste-back box: load a split or meal plan the AI built into the app */
function AiApplyBox({ hint, onApply }) {
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState("");
  const [msg, setMsg] = useState(null);
  return (
    <div className="mt-4" style={{ border: `1px dashed ${LINE}`, borderRadius: 10, padding: "10px 12px" }}>
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2 w-full"
        style={{ background: "none", border: "none", cursor: "pointer", padding: 0, width: "100%" }}>
        <RefreshCw size={13} color={RED} />
        <span style={{ ...fontDisplay, color: PAPER, fontSize: 11, letterSpacing: "0.14em" }} className="uppercase">Refresh from AI</span>
        <ChevronRight size={14} color={MUTED} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .15s", marginLeft: "auto" }} />
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, lineHeight: 1.55 }}>{hint}</p>
          <textarea style={{ ...inputStyle, minHeight: 96, resize: "vertical" }} placeholder="Paste the AI's result block here…"
            value={txt} onChange={(e) => { setTxt(e.target.value); setMsg(null); }} />
          <div className="flex items-center gap-2 flex-wrap">
            <Btn onClick={() => { const r = onApply(txt); setMsg(r); if (r.ok) setTxt(""); }} disabled={!txt.trim()}>
              <RefreshCw size={14} /> Apply to app
            </Btn>
            {msg && <span style={{ ...fontBody, color: msg.ok ? "#3ddc84" : RED, fontSize: 12 }}>{msg.text}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

/* labeled photo upload slot (tap to add, shows thumbnail when filled) */
function PhotoSlot({ label, photo, onPick, onClear, outline }) {
  const ref = useRef(null);
  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      <input ref={ref} type="file" accept="image/*" style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (f) {
            try { onPick(await compressImage(f)); } catch { alert("Couldn't read that photo."); }
          }
          e.target.value = "";
        }} />
      {photo ? (
        <div className="relative">
          <img src={photo} alt={`${label} physique photo`} style={{ width: "100%", height: 130, objectFit: "cover", borderRadius: 12, border: `1px solid ${RED}`, display: "block" }} />
          <button onClick={onClear}
            style={{ position: "absolute", top: 6, right: 6, background: SATIN, border: "none", borderRadius: 99, width: 18, height: 18, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <X size={11} color={PAPER} />
          </button>
          <div style={{ ...fontDisplay, color: RED, fontSize: 9.5, letterSpacing: "0.16em", marginTop: 6, textAlign: "center" }} className="uppercase">
            {label} ✓
          </div>
        </div>
      ) : (
        <button onClick={() => ref.current?.click()}
          style={{
            width: "100%", height: 130, borderRadius: 12, cursor: "pointer", padding: "0 4px",
            background: SURFACE2, border: `2px dashed ${LINE}`, position: "relative", overflow: "hidden",
            display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 6,
          }}>
          {outline && <BodyOutline view={outline} />}
          <Camera size={18} color={RED} style={{ position: "relative" }} />
          <span style={{ ...fontDisplay, color: PAPER, fontSize: 10.5, letterSpacing: "0.12em", textAlign: "center" }} className="uppercase">Add {label}</span>
          <span style={{ ...fontBody, color: MUTED, fontSize: 10 }}>Tap to upload</span>
        </button>
      )}
    </div>
  );
}

/* read a picked file at a size that still looks sharp after zooming in */
const readForCrop = (file) => compressImage(file, 1400, 0.9);

/* zoom + drag to frame a profile photo (pinch, slider, or mouse wheel) */
function AvatarCropper({ src, onCancel, onSave }) {
  const BOX = 280;
  const [img, setImg] = useState(null);
  const [z, setZ] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const ptrs = useRef(new Map());
  const pinch = useRef(null);
  useEffect(() => {
    const im = new Image();
    im.onload = () => setImg({ el: im, w: im.naturalWidth, h: im.naturalHeight });
    im.src = src;
  }, [src]);
  const base = img ? BOX / Math.min(img.w, img.h) : 1;
  const dw = img ? img.w * base * z : BOX, dh = img ? img.h * base * z : BOX;
  const clamp = (p, zz = z) => {
    if (!img) return p;
    const w = img.w * base * zz, h = img.h * base * zz;
    const mx = (w - BOX) / 2, my = (h - BOX) / 2;
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };
  const setZoom = (nz) => { const zz = Math.max(1, Math.min(5, nz)); setZ(zz); setPos((p) => clamp(p, zz)); };
  const onDown = (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size === 2) {
      const [a, b] = [...ptrs.current.values()];
      pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z };
    }
  };
  const onMove = (e) => {
    const prev = ptrs.current.get(e.pointerId);
    if (!prev) return;
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.current.size >= 2 && pinch.current) {
      const [a, b] = [...ptrs.current.values()];
      setZoom(pinch.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d));
    } else if (ptrs.current.size === 1) {
      setPos((p) => clamp({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }));
    }
  };
  const onUp = (e) => { ptrs.current.delete(e.pointerId); if (ptrs.current.size < 2) pinch.current = null; };
  const save = () => {
    if (!img) return;
    const OUT = 480, k = OUT / BOX;
    const c = document.createElement("canvas");
    c.width = OUT; c.height = OUT;
    const ctx = c.getContext("2d");
    ctx.drawImage(img.el, (BOX / 2 - dw / 2 + pos.x) * k, (BOX / 2 - dh / 2 + pos.y) * k, dw * k, dh * k);
    onSave(c.toDataURL("image/jpeg", 0.85));
  };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 420, background: "rgba(0,0,0,0.88)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div style={{ width: "min(360px, 100%)", background: SURFACE, border: `1px solid ${LINE}`, borderTop: `2px solid ${RED}`, borderRadius: 18, padding: 18 }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Frame your photo</Eyebrow>
          <button onClick={onCancel} aria-label="Cancel" style={{ background: "none", border: "none", cursor: "pointer" }}><X size={16} color={MUTED} /></button>
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 6, marginBottom: 12 }}>Drag to position · pinch or use the slider to zoom</p>
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onWheel={(e) => setZoom(z * (e.deltaY < 0 ? 1.08 : 0.93))}
          style={{ width: BOX, height: BOX, margin: "0 auto", position: "relative", overflow: "hidden", borderRadius: 14, background: "#000", touchAction: "none", cursor: "grab", userSelect: "none" }}>
          {img && <img src={src} alt="" draggable={false}
            style={{ position: "absolute", left: BOX / 2 - dw / 2 + pos.x, top: BOX / 2 - dh / 2 + pos.y, width: dw, height: dh, maxWidth: "none", pointerEvents: "none" }} />}
          <div style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: "0 0 0 999px rgba(0,0,0,0.55)", border: "2px solid rgba(255,255,255,0.85)", pointerEvents: "none" }} />
        </div>
        <div className="flex items-center gap-3 mt-4">
          <button onClick={() => setZoom(z - 0.25)} aria-label="Zoom out" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}><ZoomOut size={18} color={PAPER} /></button>
          <input type="range" min="1" max="5" step="0.01" value={z} onChange={(e) => setZoom(parseFloat(e.target.value))} aria-label="Zoom"
            style={{ flex: 1, accentColor: "#CF3727" }} />
          <button onClick={() => setZoom(z + 0.25)} aria-label="Zoom in" style={{ background: "none", border: "none", cursor: "pointer", padding: 4 }}><ZoomIn size={18} color={PAPER} /></button>
        </div>
        <div className="flex gap-2 mt-4">
          <Btn onClick={save} disabled={!img} style={{ flex: 1, justifyContent: "center" }}><Check size={14} /> Save photo</Btn>
          <Btn variant="ghost" onClick={onCancel}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

/* tap a saved profile photo → it pops out big, like Instagram */
function AvatarViewer({ src, name, onClose, onChange, onAdjust }) {
  const [shown, setShown] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setShown(true)); return () => cancelAnimationFrame(t); }, []);
  return (
    <div onClick={onClose} role="dialog" aria-label="Profile photo"
      style={{ position: "fixed", inset: 0, zIndex: 410, background: `rgba(0,0,0,${shown ? 0.9 : 0})`, backdropFilter: "blur(6px)", WebkitBackdropFilter: "blur(6px)",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24, transition: "background .2s ease" }}>
      <button onClick={onClose} aria-label="Close" style={{ position: "absolute", top: "calc(16px + env(safe-area-inset-top))", right: 16, background: "rgba(255,255,255,0.12)", border: "none", borderRadius: 99, width: 38, height: 38, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
        <X size={18} color="#fff" />
      </button>
      <img src={src} alt={name ? `${name}'s profile photo` : "Profile photo"} onClick={(e) => e.stopPropagation()}
        style={{ width: "min(78vw, 420px)", height: "min(78vw, 420px)", objectFit: "cover", borderRadius: "50%", boxShadow: "0 20px 60px rgba(0,0,0,0.6)",
          transform: shown ? "scale(1)" : "scale(0.55)", opacity: shown ? 1 : 0, transition: "transform .22s cubic-bezier(.2,.8,.2,1), opacity .18s ease" }} />
      {name && <div style={{ ...fontDisplay, color: "#fff", fontSize: 18, letterSpacing: "0.08em", marginTop: 18 }} className="uppercase">{name}</div>}
      <div className="flex gap-2 mt-4" onClick={(e) => e.stopPropagation()}>
        <Btn onClick={onChange}><Camera size={14} /> Change photo</Btn>
        <Btn variant="ghost" onClick={onAdjust} style={{ color: "#fff", borderColor: "rgba(255,255,255,0.3)" }}><ZoomIn size={14} /> Adjust</Btn>
      </div>
    </div>
  );
}

/* pick → frame → save; used everywhere a profile photo is set */
function useAvatarFlow(onPick) {
  const ref = useRef(null);
  const [cropSrc, setCropSrc] = useState(null);
  const input = (
    <input ref={ref} type="file" accept="image/*" style={{ display: "none" }}
      onChange={async (e) => {
        const f = e.target.files?.[0];
        if (f) { try { setCropSrc(await readForCrop(f)); } catch { alert("Couldn't read that photo."); } }
        e.target.value = "";
      }} />
  );
  const cropper = cropSrc && <AvatarCropper src={cropSrc} onCancel={() => setCropSrc(null)} onSave={(d) => { onPick(d); setCropSrc(null); }} />;
  return { pick: () => ref.current?.click(), adjust: (src) => setCropSrc(src), ui: <>{input}{cropper}</> };
}

function AvatarPicker({ value, name, onPick }) {
  const flow = useAvatarFlow(onPick);
  const [viewing, setViewing] = useState(false);
  return (
    <div className="flex items-center gap-4">
      {flow.ui}
      <div style={{ position: "relative", width: 74, height: 74, flexShrink: 0 }}>
        <button onClick={() => (value ? setViewing(true) : flow.pick())} aria-label={value ? "View profile photo" : "Set profile photo"}
          style={{ width: 74, height: 74, borderRadius: 99, overflow: "hidden", border: `2px solid ${LINE}`, background: SURFACE2, cursor: "pointer", padding: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
          {value
            ? <img src={value} alt="Profile" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            : <span style={{ ...fontDisplay, color: RED, fontSize: 26 }}>{(name || "A")[0].toUpperCase()}</span>}
        </button>
        <button onClick={flow.pick} aria-label={value ? "Change profile photo" : "Add profile photo"}
          style={{ position: "absolute", bottom: -2, right: -2, background: SATIN, borderRadius: 99, width: 29, height: 29, display: "flex", alignItems: "center", justifyContent: "center", border: `2px solid ${SURFACE}`, cursor: "pointer", padding: 0 }}>
          <Camera size={15} color="#fff" />
        </button>
      </div>
      <div>
        <div style={{ ...fontBody, color: PAPER, fontSize: 14, fontWeight: 600 }}>{name?.trim() || "Your profile"}</div>
        <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{value ? "Tap your photo to view it · camera to change" : "Tap to add a profile photo"}</div>
      </div>
      {viewing && value && (
        <AvatarViewer src={value} name={name?.trim()} onClose={() => setViewing(false)}
          onChange={() => { setViewing(false); flow.pick(); }}
          onAdjust={() => { setViewing(false); flow.adjust(value); }} />
      )}
    </div>
  );
}

/* compact "change photo" button for menus — same frame-and-zoom flow */
function AvatarChangeButton({ label, onPick }) {
  const flow = useAvatarFlow(onPick);
  return (<>{flow.ui}<Btn variant="ghost" onClick={flow.pick}><ImagePlus size={14} /> {label}</Btn></>);
}

const GRID_HINTS = [["Goal", "Post your goals"], ["Progress", "Share your progress"], ["Meal", "Log your meals"], ["Workout", "Post a workout"], ["Thought", "Drop a thought"], ["Goal", "Anything on your mind"]];

function BodyCompCard({ profile }) {
  const [bmiNote, setBmiNote] = useState("");
  const [bmiLoading, setBmiLoading] = useState(false);
  const [bmiPhotos, setBmiPhotos] = useState({ front: null, back: null, side: null });
  const h = parseFloat(profile.heightIn) || 0;
  const w = parseFloat(profile.weightLb) || 0;
  const bmi = h > 0 && w > 0 ? (703 * w) / (h * h) : null;
  const bmiCat = !bmi ? "" : bmi < 18.5 ? "Underweight" : bmi < 25 ? "Healthy range" : bmi < 30 ? "Overweight" : "Obese range";
  const picCount = [bmiPhotos.front, bmiPhotos.back, bmiPhotos.side].filter(Boolean).length;
  const PlatformLogo = getPlatform(profile.aiPlatform).Logo;

  const aiBmi = async () => {
    setBmiLoading(true);
    setBmiNote("");
    const pics = [bmiPhotos.front, bmiPhotos.back, bmiPhotos.side].filter(Boolean);
    try {
      const prompt = `You are an encouraging but honest personal-training assistant doing a body-composition check-in.
Client stats: height ${Math.floor(h / 12)}'${Math.round(h % 12)}\", weight ${w} lb, BMI ${bmi.toFixed(1)} (${bmiCat}). Goal: ${goalText(profile)}. Trains 6 days/week (push/pull split with an optional Hyrox/CrossFit-style conditioning day).
${pics.length > 0 ? `${pics.length} physique photo${pics.length > 1 ? "s are" : " is"} attached (from the front/back/side set). Use them to give a visual estimate of body-fat percentage range and where they carry muscle vs fat, and explain how that changes the BMI interpretation (muscular people often read 'overweight' on BMI).` : "No photos attached — interpret the BMI number alone and note its limits."}
In 4-5 short sentences: give your assessment, then one concrete recommendation toward their goal. Plain language, no headers or bullet points. Note this is a visual estimate, not a medical measurement.`;
      const content = [...pics.map(dataUrlToImageBlock), { type: "text", text: prompt }];
      const txt = await askClaude([{ role: "user", content }], 1000);
      setBmiNote(txt);
    } catch {
      /* built-in engine takes over when external AI is unavailable */
      setBmiNote(localBmiInsight(bmi, bmiCat, profile.goal, pics.length, h, w));
    }
    setBmiLoading(false);
  };

  return (
<Card>
        <div className="flex items-center justify-between">
          <Eyebrow>Photos · Body comp</Eyebrow>
          <Sparkles size={16} color={RED} />
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
          Add your front, back, and side photos — the AI reads them together with your height and weight. Same spot, same lighting each time.
        </p>
        <div className="flex gap-2 mt-3">
          <PhotoSlot label="Front" outline="front" photo={bmiPhotos.front}
            onPick={(p) => setBmiPhotos({ ...bmiPhotos, front: p })}
            onClear={() => setBmiPhotos({ ...bmiPhotos, front: null })} />
          <PhotoSlot label="Back" outline="back" photo={bmiPhotos.back}
            onPick={(p) => setBmiPhotos({ ...bmiPhotos, back: p })}
            onClear={() => setBmiPhotos({ ...bmiPhotos, back: null })} />
          <PhotoSlot label="Side" outline="side" photo={bmiPhotos.side}
            onPick={(p) => setBmiPhotos({ ...bmiPhotos, side: p })}
            onClear={() => setBmiPhotos({ ...bmiPhotos, side: null })} />
        </div>
        {bmi ? (
          <div className="mt-4 flex items-end gap-4">
            <div style={{ ...fontMono, fontSize: 44, lineHeight: 1, color: PAPER }}>{bmi.toFixed(1)}</div>
            <div>
              <div style={{ ...fontDisplay, color: RED, fontSize: 14, letterSpacing: "0.1em" }} className="uppercase">BMI · {bmiCat}</div>
              <div style={{ ...fontBody, color: MUTED, fontSize: 12 }}>{Math.floor(h / 12)}'{Math.round(h % 12)}" · {w} lb{picCount > 0 ? ` · ${picCount} photo${picCount > 1 ? "s" : ""} attached` : ""}</div>
            </div>
          </div>
        ) : (
          <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 12 }}>Enter your height and weight above to calculate BMI.</p>
        )}
        {bmi && (
          <div className="mt-4 space-y-3">
            <Btn onClick={aiBmi} disabled={bmiLoading} style={{ width: "100%", justifyContent: "center" }}>
              {bmiLoading ? <RefreshCw size={14} className="animate-spin" /> : <PlatformLogo s={14} />}
              {bmiLoading ? "Analyzing your photos…" : picCount > 0 ? "Analyze my photos with AI" : "Get AI insight (numbers only)"}
            </Btn>
            {bmiNote && (
              <p style={{ ...fontBody, color: PAPER, fontSize: 13, lineHeight: 1.6, borderLeft: `2px solid ${RED}`, paddingLeft: 12 }}>{bmiNote}</p>
            )}
            <p style={{ ...fontBody, color: MUTED, fontSize: 11 }}>
              Visual estimate only — not a medical measurement. Photos here aren't saved; use the weigh-in section below to keep progress photos.
            </p>
          </div>
        )}
      </Card>
  );
}

function WeighInsCard({ profile, setProfile, progress, setProgress }) {
  const [newWeight, setNewWeight] = useState("");
  const [newPhoto, setNewPhoto] = useState(null);
  const addWeighIn = () => {
    const wt = parseFloat(newWeight);
    if (!wt) { alert("Enter a weight first."); return; }
    const entry = { id: Date.now().toString(), date: localKey(new Date()), weight: wt, photo: newPhoto };
    setProgress([entry, ...progress].slice(0, 30)); // keep last 30 to stay under storage limits
    setNewWeight("");
    setNewPhoto(null);
    setProfile({ ...profile, weightLb: String(wt) });
  };

  const delta = progress.length >= 2 ? (progress[0].weight - progress[progress.length - 1].weight) : null;

  return (
<Card>
        <div className="flex items-center justify-between">
          <Eyebrow>Progress · weigh-ins</Eyebrow>
          <Scale size={16} color={RED} />
        </div>
        <div className="flex gap-2 mt-4">
          <input style={inputStyle} placeholder="Today's weight (lb)" value={newWeight} onChange={(e) => setNewWeight(e.target.value)} inputMode="decimal" />
          <PhotoPick label={newPhoto ? "Photo ✓" : "Photo"} onPick={setNewPhoto} />
          <Btn onClick={addWeighIn}><Plus size={14} /></Btn>
        </div>
        {newPhoto && (
          <div className="mt-2 flex items-center gap-2">
            <img src={newPhoto} alt="Check-in preview" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8, border: `1px solid ${LINE}` }} />
            <button onClick={() => setNewPhoto(null)} style={{ ...fontBody, background: "none", border: "none", color: MUTED, fontSize: 12, cursor: "pointer" }}>remove</button>
          </div>
        )}

        {progress.length > 0 && (
          <>
            {delta !== null && (
              <div className="flex items-center gap-2 mt-4" style={{ ...fontMono, fontSize: 13, color: delta <= 0 ? RED : PAPER }}>
                <Flame size={14} color={RED} />
                {delta === 0 ? "Holding steady" : `${delta > 0 ? "+" : ""}${delta.toFixed(1)} lb since first check-in`}
              </div>
            )}
            <div className="mt-3 space-y-2">
              {progress.map((p) => (
                <div key={p.id} className="flex items-center justify-between" style={{ background: SURFACE2, borderRadius: 10, padding: "8px 12px", border: `1px solid ${LINE}` }}>
                  <div className="flex items-center gap-3">
                    {p.photo ? (
                      <img src={p.photo} alt={`Check-in ${p.date}`} style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8 }} />
                    ) : (
                      <div style={{ width: 44, height: 44, borderRadius: 8, background: SURFACE, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <Scale size={16} color={MUTED} />
                      </div>
                    )}
                    <div>
                      <div style={{ ...fontMono, color: PAPER, fontSize: 15 }}>{p.weight} lb</div>
                      <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{p.date}</div>
                    </div>
                  </div>
                  <button onClick={() => setProgress(progress.filter((x) => x.id !== p.id))} style={{ background: "none", border: "none", cursor: "pointer" }}>
                    <Trash2 size={14} color={MUTED} />
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
        {progress.length === 0 && (
          <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 12 }}>
            Log your first weigh-in. Same day each week, same lighting for photos — that's how you actually see change.
          </p>
        )}
      </Card>
  );
}

function SettingsPanel({ profile, setProfile, onClose }) {
  return (
    <div className="fixed inset-0 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.7)", zIndex: 95 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: SURFACE, borderTop: `2px solid ${RED}`, borderRadius: "18px 18px 0 0", padding: 20, width: "100%", maxWidth: 560, maxHeight: "85vh", overflowY: "auto" }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Settings</Eyebrow>
          <button onClick={onClose} style={{ background: "none", border: `1px solid ${LINE}`, borderRadius: 8, padding: 6, cursor: "pointer" }}>
            <X size={16} color={PAPER} />
          </button>
        </div>
        <div className="mt-4">
          <div style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.18em" }} className="uppercase">Your AI platform</div>
          <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>
            Pick the AI you use — its icon becomes the AI button in the top bar. ChatGPT is the default and opens your account with your "pdray performance" folder.
          </p>
          <div className="flex gap-2 mt-3 flex-wrap items-center">
            {AI_PLATFORMS.map((p) => {
              const active = (profile.aiPlatform || "chatgpt") === p.id;
              const L = p.Logo;
              return (
                <button key={p.id} title={p.name} onClick={() => setProfile({ ...profile, aiPlatform: p.id })}
                  style={{ width: 30, height: 30, borderRadius: 8, cursor: "pointer", background: active ? SURFACE2 : "transparent", border: `1px solid ${active ? RED : LINE}`, display: "flex", alignItems: "center", justifyContent: "center", padding: 0 }}>
                  <L s={14} />
                </button>
              );
            })}
            <span style={{ ...fontDisplay, color: RED, fontSize: 10, letterSpacing: "0.15em", marginLeft: 4 }} className="uppercase">
              {getPlatform(profile.aiPlatform).name}
            </span>
          </div>
        </div>
        <div className="mt-5" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
          <div style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.18em" }} className="uppercase">Integrations</div>
          <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>
            Sync your watch and training apps. Connections go live when accounts launch — tell your coach which ones you use.
          </p>
          <div className="mt-3 space-y-2">
            {[["Strava", "Runs, rides & activities"], ["Garmin", "Watch workouts & heart rate"], ["Apple Health", "Steps, sleep & weight"], ["WHOOP", "Recovery & strain"], ["Oura", "Sleep & readiness"]].map(([n, d]) => (
              <div key={n} className="flex items-center justify-between" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "9px 12px" }}>
                <div>
                  <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{n}</div>
                  <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{d}</div>
                </div>
                <span style={{ ...fontDisplay, fontSize: 9, letterSpacing: "0.14em", color: MUTED, border: `1px solid ${LINE}`, borderRadius: 99, padding: "3px 10px" }} className="uppercase">Soon</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ====================================================================== */
/* TAB 1 — PROFILE                                                        */
/* ====================================================================== */
function ProfileTab({ profile, setProfile, posts, setPosts }) {
  const [draft, setDraft] = useState(profile);
  const [saved, setSaved] = useState(false);
  const [composeTag, setComposeTag] = useState(null);
  const [postText, setPostText] = useState("");
  const [postPhoto, setPostPhoto] = useState(null);

  const publish = () => {
    if (!postText.trim() && !postPhoto) return;
    setPosts([{ id: Date.now().toString(), author: draft.name?.trim() || "Anonymous athlete", tag: composeTag || "Goal", text: postText.trim(), photo: postPhoto, likes: 0, date: new Date().toISOString() }, ...posts].slice(0, 40));
    setPostText(""); setPostPhoto(null); setComposeTag(null);
  };

  useEffect(() => {
    const t = parseFloat(profile.heightIn);
    setDraft({
      ...profile,
      heightFt: profile.heightFt ?? (t ? String(Math.floor(t / 12)) : ""),
      heightInch: profile.heightInch ?? (t ? String(Math.round(t % 12)) : ""),
    });
  }, [profile]);

  const setHeight = (ft, inch) => {
    const total = (parseFloat(ft) || 0) * 12 + (parseFloat(inch) || 0);
    setDraft((d) => ({ ...d, heightFt: ft, heightInch: inch, heightIn: total ? String(total) : "" }));
  };

  const save = () => {
    setProfile(draft);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <div className="space-y-5">
      {/* identity / stats */}
      <Card>
        <Eyebrow>Athlete profile</Eyebrow>
        <div className="mt-4">
          <AvatarPicker value={draft.avatar} name={draft.name}
            onPick={(p) => { const nd = { ...draft, avatar: p }; setDraft(nd); setProfile(nd); }} />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <Field label="Name">
            <input style={inputStyle} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Your name" />
          </Field>
          <Field label="Age">
            <input style={inputStyle} value={draft.age} onChange={(e) => setDraft({ ...draft, age: e.target.value })} placeholder="28" inputMode="numeric" />
          </Field>
          <Field label="Height">
            <div className="flex gap-2">
              <input style={inputStyle} value={draft.heightFt ?? ""} onChange={(e) => setHeight(e.target.value, draft.heightInch)}
                placeholder="ft" inputMode="numeric" aria-label="Height, feet" />
              <input style={inputStyle} value={draft.heightInch ?? ""} onChange={(e) => setHeight(draft.heightFt, e.target.value)}
                placeholder="in" inputMode="numeric" aria-label="Height, inches" />
            </div>
          </Field>
          <Field label="Weight (lb)">
            <input style={inputStyle} value={draft.weightLb} onChange={(e) => setDraft({ ...draft, weightLb: e.target.value })} placeholder="185" inputMode="decimal" />
          </Field>
          <Field label="Sex (for app visuals)">
            <select style={inputStyle} value={draft.sex || ""} onChange={(e) => { const nd = { ...draft, sex: e.target.value }; setDraft(nd); setProfile(nd); }}>
              <option value="">Prefer not to say</option>
              <option>Male</option>
              <option>Female</option>
            </select>
          </Field>
        </div>
        <div className="mt-3">
          <div role="group" aria-label="Your top 2 goals">
            <div style={{ ...fontBody, color: MUTED, fontSize: 12, marginBottom: 6 }}>Your top 2 goals</div>
            {(() => {
              const picks = [draft.goal, draft.goal2].filter(Boolean);
              const toggle = (g) => {
                let next = picks.includes(g) ? picks.filter((x) => x !== g) : picks.length < 2 ? [...picks, g] : [picks[0], g];
                setDraft({ ...draft, goal: next[0] || "", goal2: next[1] || "" });
              };
              const opts = [...GOAL_OPTIONS, ...picks.filter((x) => !GOAL_OPTIONS.includes(x))];
              return (
                <div>
                  <div style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginBottom: 8 }}>
                    Tap up to two — first tap is your #1 priority. {picks.length === 2 ? "Tap another to swap out #2." : ""}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {opts.map((g) => {
                      const i = picks.indexOf(g);
                      const on = i >= 0;
                      return (
                        <button key={g} type="button" onClick={() => toggle(g)} aria-pressed={on}
                          style={{ ...fontBody, fontSize: 13, fontWeight: on ? 700 : 500, padding: "8px 12px", borderRadius: 99, cursor: "pointer",
                            display: "inline-flex", alignItems: "center", gap: 6,
                            background: on ? SATIN : "transparent", color: on ? "#fff" : PAPER, border: `1px solid ${on ? "transparent" : LINE}` }}>
                          {on && <span style={{ width: 18, height: 18, borderRadius: 99, display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 800, border: "1.5px solid currentColor" }}>{i + 1}</span>}
                          {g}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
        <div className="mt-4">
          <Btn onClick={save}>{saved ? <Check size={14} /> : null}{saved ? "Saved" : "Save profile"}</Btn>
        </div>
      </Card>

      {/* your posts — instagram-style grid */}
      <Card>
        <div className="flex items-center justify-between">
          <Eyebrow>Your posts</Eyebrow>
          <span style={{ ...fontMono, color: MUTED, fontSize: 11 }}>{posts.length} post{posts.length === 1 ? "" : "s"}</span>
        </div>
        <div className="mt-3" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
          {posts.map((p) => (
            <div key={p.id} style={{ aspectRatio: "1", borderRadius: 8, overflow: "hidden", background: SURFACE2, border: `1px solid ${LINE}` }}>
              {p.photo ? (
                <img src={p.photo} alt={p.tag} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              ) : (
                <div style={{ padding: 8 }}>
                  <div style={{ ...fontDisplay, color: RED, fontSize: 9, letterSpacing: "0.14em" }} className="uppercase">{p.tag}</div>
                  <div style={{ ...fontBody, color: PAPER, fontSize: 10.5, lineHeight: 1.4, marginTop: 4, overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical" }}>{p.text}</div>
                </div>
              )}
            </div>
          ))}
          {GRID_HINTS.slice(0, Math.max(0, 6 - posts.length)).map(([tg, hint]) => (
            <button key={hint} onClick={() => setComposeTag(tg)}
              style={{ aspectRatio: "1", borderRadius: 8, background: "transparent", border: `1px dashed ${LINE}`, cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, padding: 6 }}>
              <Plus size={14} color={MUTED} />
              <span style={{ ...fontBody, color: MUTED, fontSize: 10, textAlign: "center", lineHeight: 1.35 }}>{hint}</span>
            </button>
          ))}
        </div>
        {composeTag !== null && (
          <div className="mt-4" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
            <div className="flex gap-2 flex-wrap">
              {POST_TAGS.map((t) => (
                <button key={t} onClick={() => setComposeTag(t)}
                  style={{ ...fontDisplay, fontSize: 11, letterSpacing: "0.12em", padding: "5px 12px", borderRadius: 99, cursor: "pointer", background: composeTag === t ? SATIN : "transparent", color: composeTag === t ? PAPER : MUTED, border: `1px solid ${composeTag === t ? RED : LINE}` }} className="uppercase">
                  {t}
                </button>
              ))}
            </div>
            <textarea style={{ ...inputStyle, marginTop: 12, minHeight: 70, resize: "vertical" }}
              placeholder={composeTag === "Goal" ? "This month I'm committing to…" : composeTag === "Meal" ? "Tonight's high-protein dinner…" : "Share it with the community…"}
              value={postText} onChange={(e) => setPostText(e.target.value)} />
            {postPhoto && (
              <div className="mt-2 flex items-center gap-2">
                <img src={postPhoto} alt="Post preview" style={{ maxHeight: 90, borderRadius: 10, border: `1px solid ${LINE}` }} />
                <button onClick={() => setPostPhoto(null)} style={{ ...fontBody, background: "none", border: "none", color: MUTED, fontSize: 12, cursor: "pointer" }}>remove</button>
              </div>
            )}
            <div className="flex gap-3 mt-3">
              <PhotoPick label="Photo" icon={ImagePlus} onPick={setPostPhoto} />
              <Btn onClick={publish} style={{ flex: 1, justifyContent: "center" }}>Post it</Btn>
              <Btn variant="ghost" onClick={() => setComposeTag(null)}>Cancel</Btn>
            </div>
            <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8 }}>Posts show here and in the Community feed — visible to everyone in the program.</p>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ====================================================================== */
/* TAB 2 — WORKOUTS                                                       */
/* ====================================================================== */
/* ---------- accountability stats ---------- */
const pctColor = (p) => (p >= 80 ? GREEN : p >= 50 ? "#eab308" : RED);
function StatBanner({ label, pct, caption }) {
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Eyebrow>{label}</Eyebrow>
          <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 5, lineHeight: 1.45 }}>{caption}</p>
        </div>
        <div style={{ ...fontDisplay, fontSize: 34, color: pctColor(pct), flexShrink: 0, lineHeight: 1 }}>
          {pct}<span style={{ fontSize: 16 }}>%</span>
        </div>
      </div>
      <div style={{ height: 6, background: SURFACE2, borderRadius: 99, marginTop: 10, overflow: "hidden" }}>
        <div style={{ width: `${Math.min(pct, 100)}%`, height: "100%", background: pctColor(pct), borderRadius: 99, transition: "width .3s" }} />
      </div>
    </Card>
  );
}

/* day / week / month triple stat */
function TriBanner({ label, day, week, month, caption }) {
  const w = useAcctWindow();
  const [showReset, setShowReset] = useState(false);
  const cell = (lab, p) => (
    <div key={lab} style={{ flex: 1, textAlign: "center", background: SURFACE2, borderRadius: 10, padding: "10px 6px", border: `1px solid ${LINE}` }}>
      {p == null
        ? <div style={{ ...fontDisplay, fontSize: 24, color: MUTED, lineHeight: 1 }}>—</div>
        : <div style={{ ...fontDisplay, fontSize: 24, color: pctColor(p), lineHeight: 1 }}><CountUp to={p} /><span style={{ fontSize: 12 }}>%</span></div>}
      <div style={{ ...fontDisplay, color: MUTED, fontSize: 9.5, letterSpacing: "0.14em", marginTop: 4 }} className="uppercase">{lab}</div>
    </div>
  );
  const todayK = acctKey(new Date());
  const notes = [];
  if (w.start && w.start > todayK) notes.push(`Tracking starts ${fmtShort(w.start)}`);
  else if (w.start) notes.push(`Counting from ${fmtShort(w.start)}`);
  if ((w.skips || []).length) notes.push(`${w.skips.length} skipped stretch${w.skips.length > 1 ? "es" : ""}`);
  return (
    <>
    <Card className="pd-acct">
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>{label}</Eyebrow>
        <button onClick={() => setShowReset(true)} aria-label="Reset or skip days" title="Reset or skip days"
          className="flex items-center gap-1 uppercase"
          style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", color: RED, background: "transparent", border: `1px solid ${LINE}`, borderRadius: 99, padding: "5px 10px", cursor: "pointer", flexShrink: 0 }}>
          <RefreshCw size={12} color={RED} /> Reset
        </button>
      </div>
      <div className="flex gap-2 mt-3">{cell("Today", day)}{cell("This week", week)}{cell("This month", month)}</div>
      {notes.length > 0 && (
        <p style={{ ...fontBody, color: PAPER, fontSize: 11.5, marginTop: 8, marginBottom: 0, borderLeft: `2px solid ${RED}`, paddingLeft: 8 }}>{notes.join(" · ")}</p>
      )}
      {caption && <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8, marginBottom: 0 }}>{caption}</p>}
    </Card>
    {showReset && <AcctResetPanel onClose={() => setShowReset(false)} />}
    </>
  );
}

/* reset / skip-days panel for the accountability percentages */
function AcctResetPanel({ onClose }) {
  const w = useAcctWindow();
  const todayK = acctKey(new Date());
  const tmr = new Date(); tmr.setDate(tmr.getDate() + 1);
  const tomorrowK = acctKey(tmr);
  const [start, setStart] = useState(w.start || todayK);
  const [from, setFrom] = useState(todayK);
  const [to, setTo] = useState(todayK);
  const chip = (lab, val) => (
    <button key={lab} onClick={() => setStart(val)} className="uppercase"
      style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", padding: "6px 12px", borderRadius: 99, cursor: "pointer",
        background: start === val ? SATIN : "transparent", color: start === val ? "#fff" : MUTED, border: `1px solid ${start === val ? RED : LINE}` }}>
      {lab}
    </button>
  );
  const addSkip = () => {
    if (!from || !to) return;
    const a = from <= to ? from : to, b = from <= to ? to : from;
    setAcctWindow({ ...w, skips: [...(w.skips || []), { from: a, to: b }].sort((x, y) => (x.from < y.from ? -1 : 1)) });
  };
  const sub = { ...fontDisplay, color: PAPER, fontSize: 12.5, letterSpacing: "0.12em", fontWeight: 600 };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 320, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(440px, 100%)", maxHeight: "88vh", overflowY: "auto", background: SURFACE, border: `1px solid ${LINE}`, borderTop: `2px solid ${RED}`, borderRadius: 16, padding: 18 }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Reset accountability</Eyebrow>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer" }}><X size={16} color={MUTED} /></button>
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
          Applies to your Training, Fuel and Commitment percentages. Your check-offs are never deleted — days outside the window just stop counting, so you can undo any of this.
        </p>

        <div className="uppercase mt-4" style={sub}>Start fresh from</div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 4, lineHeight: 1.5 }}>
          Starting mid-week or mid-month? Pick your day one. Days before it won't count against you.
        </p>
        <div className="flex gap-2 mt-2 flex-wrap items-center">
          {chip("Today", todayK)}{chip("Tomorrow", tomorrowK)}
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 10px", fontSize: 12.5 }} />
        </div>
        <div className="flex gap-2 mt-3">
          <Btn onClick={() => { setAcctWindow({ ...w, start }); onClose(); }} style={{ flex: 1, justifyContent: "center" }}>
            <RefreshCw size={14} /> Start fresh {start === todayK ? "today" : start === tomorrowK ? "tomorrow" : fmtShort(start)}
          </Btn>
        </div>

        <div style={{ borderTop: `1px solid ${LINE}`, marginTop: 16, paddingTop: 14 }}>
          <div className="uppercase" style={sub}>Skip days</div>
          <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 4, lineHeight: 1.5 }}>
            Sick, traveling, life happened? Excuse those days — they drop out of every percentage and won't break your streaks.
          </p>
          <div className="flex gap-2 mt-2 items-center flex-wrap">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 10px", fontSize: 12.5 }} />
            <span style={{ ...fontBody, color: MUTED, fontSize: 12 }}>to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ ...inputStyle, width: "auto", padding: "6px 10px", fontSize: 12.5 }} />
            <Btn variant="ghost" onClick={addSkip}><Plus size={14} /> Skip</Btn>
          </div>
          {(w.skips || []).length > 0 && (
            <div className="mt-3 space-y-2">
              {w.skips.map((r, i) => (
                <div key={`${r.from}-${r.to}-${i}`} className="flex items-center justify-between" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "8px 12px" }}>
                  <span style={{ ...fontBody, color: PAPER, fontSize: 12.5 }}>{r.from === r.to ? fmtShort(r.from) : `${fmtShort(r.from)} – ${fmtShort(r.to)}`}</span>
                  <button onClick={() => setAcctWindow({ ...w, skips: w.skips.filter((_, j) => j !== i) })} aria-label="Remove skipped days" style={{ background: "none", border: "none", cursor: "pointer" }}>
                    <X size={14} color={MUTED} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {(w.start || (w.skips || []).length > 0) && (
          <div style={{ borderTop: `1px solid ${LINE}`, marginTop: 16, paddingTop: 14 }}>
            <Btn variant="ghost" onClick={() => { setAcctWindow({ start: null, skips: [] }); onClose(); }} style={{ width: "100%", justifyContent: "center" }}>
              Undo all — count every day again
            </Btn>
          </div>
        )}
      </div>
    </div>
  );
}

/* expected checkable workout items for a weekday — mirrors the Train tab */
function trainItemsFor(weekday, customSplit) {
  const split = applySplitEdits(customSplit ? customSplit.days : SPLIT, !!customSplit);
  const today = (split || []).find((x) => x.day === weekday);
  const hasEx = !!(today && today.exercises && today.exercises.length);
  const hyrox = !!(today && today.hyrox);
  if (!hasEx && !hyrox && (weekday === "Sunday" || !today || /rest/i.test(today.focus || ""))) return [];
  if (customSplit && !today) return [];
  const legDay = !!today && (!customSplit ? (today.src === "Monday" || today.src === "Thursday") : (!!today.hyrox || /\bleg/i.test(today.focus || "")));
  const extras = (cardioAbs.hidden ? [] : cardioAbs.items || []).filter((x) => !(x.skipLeg && legDay));
  const items = extras.filter((x) => x.at === "start").map((x) => x.id);
  if (hyrox) HYROX.forEach((h, i) => { items.push(`${weekday} · Run ${i + 1} (${h.run})`); items.push(`${weekday} · ${h.station}`); });
  if (today && today.exercises) today.exercises.forEach((ex) => items.push(`${weekday} · ${ex.name}`));
  extras.filter((x) => x.at !== "start").forEach((x) => items.push(x.id));
  return items;
}
const last7Dates = () => [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return d; });

/* ---------- commitment calendar (Google-style week view) ---------- */
const CAL_COLORS = {
  red: { bg: "#CF3727", fg: "#ffffff" },
  pink: { bg: "#f58fb0", fg: "#2b0812" },
  white: { bg: "#f6f4ef", fg: "#141414" },
  grey: { bg: "#8f8f8f", fg: "#ffffff" },
  black: { bg: "#161616", fg: "#ffffff" },
};
const DUR_OPTS = [["30", "30 min"], ["45", "45 min"], ["60", "1 hr"], ["90", "1.5 hr"], ["120", "2 hr"], ["180", "3 hr"]];
function CommitCalendar({ commitments, setCommitments, events, setEvents }) {
  const [calView, setCalView] = useState("week");
  const [anchor, setAnchor] = useState(() => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; });
  const [creator, setCreator] = useState(null);
  const [editEv, setEditEv] = useState(null);
  const lpTimer = useRef(null);
  const lpStart = useRef(null);
  const now = new Date();
  const H0 = 5, H1 = 22, PX = 44;
  const todayKey = now.toDateString();
  const nowY = ((now.getHours() * 60 + now.getMinutes()) - H0 * 60) / 60 * PX;

  const blocksFor = (d) => {
    const key = localKey(d);
    const wd = d.getDay();
    const list = [];
    commitments.filter((c) => c.cal?.on && c.cal.start).forEach((c) =>
      list.push({ key: "c" + c.id, src: "commit", ref: c, text: c.text, start: c.cal.start, mins: c.cal.mins, color: c.cal.color }));
    (events || []).forEach((e) => {
      const show = e.repeat === "daily" || (e.repeat === "weekly" && new Date(`${e.day}T00:00`).getDay() === wd) || (e.repeat !== "daily" && e.repeat !== "weekly" && e.day === key);
      if (show) list.push({ key: "e" + e.id + key, src: "event", ref: e, text: e.text, start: e.start, mins: e.mins, color: e.color });
    });
    return list;
  };
  const cycleCommit = (c) => {
    const keys = Object.keys(CAL_COLORS);
    const i = keys.indexOf(c.cal.color || "red");
    setCommitments(commitments.map((x) => (x.id === c.id ? { ...x, cal: { ...x.cal, color: keys[(i + 1) % keys.length] } } : x)));
  };
  const beginPress = (d, ev) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    const y = ev.clientY - rect.top;
    lpStart.current = { x: ev.clientX, y: ev.clientY };
    clearTimeout(lpTimer.current);
    lpTimer.current = setTimeout(() => {
      const mins = Math.max(0, Math.round(((y / PX) * 60) / 30) * 30) + H0 * 60;
      setCreator({ dateKey: localKey(d), start: `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}` });
    }, 450);
  };
  const cancelPress = (ev) => {
    if (ev && ev.type === "pointermove" && lpStart.current) {
      const dx = Math.abs(ev.clientX - lpStart.current.x), dy = Math.abs(ev.clientY - lpStart.current.y);
      if (dx < 8 && dy < 8) return;
    }
    clearTimeout(lpTimer.current);
  };
  const shift = (n) => {
    const d = new Date(anchor);
    if (calView === "day") d.setDate(d.getDate() + n);
    else if (calView === "week") d.setDate(d.getDate() + 7 * n);
    else if (calView === "month") d.setMonth(d.getMonth() + n, 1);
    else d.setFullYear(d.getFullYear() + n, 0, 1);
    setAnchor(d);
  };

  const mon = new Date(anchor);
  mon.setDate(anchor.getDate() - ((anchor.getDay() + 6) % 7));
  const days = calView === "day" ? [new Date(anchor)] : [...Array(7)].map((_, i) => { const d = new Date(mon); d.setDate(mon.getDate() + i); return d; });
  const fmtMD = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const title =
    calView === "day" ? anchor.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })
    : calView === "week" ? `${fmtMD(days[0])} – ${fmtMD(days[6])}`
    : calView === "month" ? anchor.toLocaleDateString("en-US", { month: "long", year: "numeric" })
    : String(anchor.getFullYear());

  const timeGrid = () => (
    <div style={{ overflowX: "auto" }}>
      <div style={{ minWidth: calView === "day" ? 0 : 660 }}>
        <div style={{ display: "grid", gridTemplateColumns: `46px repeat(${days.length}, 1fr)`, borderBottom: `1px solid ${LINE}` }}>
          <div />
          {days.map((d) => {
            const isToday = d.toDateString() === todayKey;
            return (
              <div key={d.toISOString()} style={{ textAlign: "center", padding: "6px 0 8px" }}>
                <div style={{ ...fontDisplay, color: isToday ? RED : MUTED, fontSize: 10, letterSpacing: "0.14em" }} className="uppercase">{d.toLocaleDateString("en-US", { weekday: "short" })}</div>
                <div style={{ ...fontDisplay, color: isToday ? "#fff" : PAPER, fontSize: 15, width: 28, height: 28, lineHeight: "28px", margin: "2px auto 0", borderRadius: 99, background: isToday ? SATIN : "transparent" }}>{d.getDate()}</div>
              </div>
            );
          })}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: `46px repeat(${days.length}, 1fr)`, position: "relative" }}>
          <div style={{ position: "relative", height: (H1 - H0) * PX }}>
            {[...Array(H1 - H0)].map((_, i) => (
              <div key={i} style={{ position: "absolute", top: i * PX - 7, right: 6, ...fontMono, color: MUTED, fontSize: 9.5 }}>
                {i === 0 ? "" : `${(H0 + i) % 12 || 12}${H0 + i >= 12 ? "pm" : "am"}`}
              </div>
            ))}
          </div>
          {days.map((d) => {
            const isToday = d.toDateString() === todayKey;
            return (
              <div key={d.toISOString()}
                onPointerDown={(ev) => beginPress(d, ev)}
                onPointerUp={cancelPress} onPointerLeave={cancelPress} onPointerMove={cancelPress}
                style={{ position: "relative", height: (H1 - H0) * PX, borderLeft: `1px solid ${LINE}`, background: isToday ? "rgba(232,64,47,0.035)" : "transparent", touchAction: "manipulation", cursor: "copy" }}>
                {[...Array(H1 - H0)].map((_, i) => (
                  <div key={i} style={{ position: "absolute", top: i * PX, left: 0, right: 0, borderTop: `1px solid ${LINE}`, opacity: 0.55, pointerEvents: "none" }} />
                ))}
                {blocksFor(d).map((b) => {
                  const [hh, mm] = b.start.split(":").map(Number);
                  const top = ((hh * 60 + mm) - H0 * 60) / 60 * PX;
                  const h = Math.max((parseInt(b.mins, 10) || 60) / 60 * PX, 20);
                  const col = CAL_COLORS[b.color || "red"];
                  const end = new Date(2000, 0, 1, hh, mm + (parseInt(b.mins, 10) || 60));
                  return (
                    <button key={b.key} className="pd-calev" data-c={b.color || "red"}
                      onPointerDown={(ev) => ev.stopPropagation()}
                      onClick={() => (b.src === "commit" ? cycleCommit(b.ref) : setEditEv(b.ref))}
                      title={b.src === "commit" ? "Commitment — tap to change color" : "Tap to edit"}
                      style={{ position: "absolute", top, left: 2, right: 2, height: h, background: col.bg, color: col.fg, border: (b.color || "red") === "white" ? `1px solid #c9c4ba` : "none", borderRadius: 6, padding: "3px 6px", textAlign: "left", cursor: "pointer", overflow: "hidden", zIndex: 2 }}>
                      <div style={{ ...fontBody, fontSize: 10.5, fontWeight: 700, lineHeight: 1.25 }}>{b.src === "commit" ? "✓ " : ""}{b.text}</div>
                      {h >= 34 && <div style={{ ...fontMono, fontSize: 9, opacity: 0.85 }}>{fmt12(b.start)} – {fmt12(`${String(end.getHours()).padStart(2, "0")}:${String(end.getMinutes()).padStart(2, "0")}`)}</div>}
                    </button>
                  );
                })}
                {isToday && nowY > 0 && nowY < (H1 - H0) * PX && (
                  <div style={{ position: "absolute", top: nowY, left: 0, right: 0, borderTop: `2px solid ${RED}`, zIndex: 3, pointerEvents: "none" }}>
                    <div style={{ width: 8, height: 8, borderRadius: 99, background: SATIN, position: "absolute", left: -4, top: -5 }} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  const monthGrid = () => {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - ((first.getDay() + 6) % 7));
    const cells = [...Array(42)].map((_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    return (
      <div style={{ padding: "0 10px 6px" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
          {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
            <div key={i} style={{ ...fontDisplay, color: MUTED, fontSize: 9.5, letterSpacing: "0.1em", textAlign: "center", padding: "4px 0" }}>{w}</div>
          ))}
          {cells.map((d) => {
            const inMonth = d.getMonth() === anchor.getMonth();
            const isToday = d.toDateString() === todayKey;
            const blocks = blocksFor(d).slice(0, 3);
            return (
              <button key={d.toISOString()} onClick={() => { setAnchor(new Date(d)); setCalView("day"); }}
                style={{ background: "none", border: `1px solid ${LINE}`, margin: -0.5, minHeight: 56, cursor: "pointer", padding: "4px 2px", textAlign: "center", opacity: inMonth ? 1 : 0.35 }}>
                <div style={{ ...fontDisplay, color: isToday ? "#fff" : PAPER, fontSize: 12, width: 22, height: 22, lineHeight: "22px", borderRadius: 99, margin: "0 auto", background: isToday ? SATIN : "transparent" }}>{d.getDate()}</div>
                <div className="flex justify-center gap-1" style={{ marginTop: 3 }}>
                  {blocks.map((b) => (
                    <span key={b.key} style={{ width: 5, height: 5, borderRadius: 99, background: CAL_COLORS[b.color || "red"].bg, border: (b.color || "red") === "white" ? "1px solid #c9c4ba" : "none", display: "inline-block" }} />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 10.5, margin: "8px 2px 4px" }}>Tap a day to open it.</p>
      </div>
    );
  };

  const yearGrid = () => (
    <div style={{ padding: "0 10px 10px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 12 }}>
      {[...Array(12)].map((_, m) => {
        const first = new Date(anchor.getFullYear(), m, 1);
        const start = new Date(first);
        start.setDate(1 - ((first.getDay() + 6) % 7));
        return (
          <button key={m} onClick={() => { setAnchor(first); setCalView("month"); }}
            style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: 8, cursor: "pointer", textAlign: "left" }}>
            <div style={{ ...fontDisplay, color: RED, fontSize: 10.5, letterSpacing: "0.12em", marginBottom: 4 }} className="uppercase">
              {first.toLocaleDateString("en-US", { month: "short" })}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)" }}>
              {[...Array(42)].map((_, i) => {
                const d = new Date(start); d.setDate(start.getDate() + i);
                const inM = d.getMonth() === m;
                const isToday = d.toDateString() === todayKey;
                return (
                  <span key={i} style={{ ...fontMono, fontSize: 7.5, textAlign: "center", lineHeight: "11px", color: isToday ? "#fff" : inM ? PAPER : "transparent", background: isToday ? SATIN : "transparent", borderRadius: 99 }}>
                    {d.getDate()}
                  </span>
                );
              })}
            </div>
          </button>
        );
      })}
    </div>
  );

  return (
    <Card style={{ padding: 0, overflow: "hidden" }}>
      <div style={{ padding: "14px 16px 10px" }}>
        <div className="flex items-center justify-between flex-wrap gap-2">
          <Eyebrow>Calendar</Eyebrow>
          <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
            {[["day", "Day"], ["week", "Week"], ["month", "Month"], ["year", "Year"]].map(([id, lab]) => (
              <button key={id} onClick={() => setCalView(id)} className="uppercase"
                style={{ ...fontDisplay, fontSize: 9.5, letterSpacing: "0.09em", padding: "7px 10px", border: "none", cursor: "pointer", background: calView === id ? SATIN : "transparent", color: calView === id ? "#fff" : MUTED }}>
                {lab}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between" style={{ marginTop: 10 }}>
          <button onClick={() => shift(-1)} aria-label="Previous" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 99, width: 28, height: 28, cursor: "pointer", color: PAPER }}>‹</button>
          <button onClick={() => { const d = new Date(); d.setHours(0, 0, 0, 0); setAnchor(d); }}
            style={{ ...fontMono, color: PAPER, fontSize: 12, background: "none", border: "none", cursor: "pointer" }} title="Jump to today">
            {title}
          </button>
          <button onClick={() => shift(1)} aria-label="Next" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 99, width: 28, height: 28, cursor: "pointer", color: PAPER }}>›</button>
        </div>
      </div>
      {calView === "month" ? monthGrid() : calView === "year" ? yearGrid() : timeGrid()}
      <p style={{ ...fontBody, color: MUTED, fontSize: 11, padding: "10px 16px 14px", margin: 0 }}>
        {calView === "day" || calView === "week"
          ? "Press and hold any time slot to add something — keep it as a calendar block or make it a commitment too. ✓ blocks are commitments (tap to recolor); tap an event to edit or delete."
          : "Tap into a day for the hour-by-hour view. Press and hold there to add something."}
      </p>

      {creator && <CalQuickCreate creator={creator} onClose={() => setCreator(null)}
        onSaveEvent={(e) => { setEvents([...(events || []), e]); setCreator(null); }}
        onSaveCommit={(c) => { setCommitments([...commitments, c]); setCreator(null); }} />}
      {editEv && <CalEventEdit ev={editEv} onClose={() => setEditEv(null)}
        onSave={(patch) => { setEvents((events || []).map((x) => (x.id === editEv.id ? { ...x, ...patch } : x))); setEditEv(null); }}
        onDelete={() => { setEvents((events || []).filter((x) => x.id !== editEv.id)); setEditEv(null); }} />}
    </Card>
  );
}

/* Google-style quick create — appears on press-and-hold */
function CalQuickCreate({ creator, onClose, onSaveEvent, onSaveCommit }) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(creator.start);
  const [mins, setMins] = useState("90");
  const [color, setColor] = useState("red");
  const [repeat, setRepeat] = useState("once");
  const [asCommit, setAsCommit] = useState(false);
  const [H, M] = start.split(":").map(Number);
  const h12 = H % 12 || 12, ap = H >= 12 ? "PM" : "AM";
  const setT = (hh, mm, a) => setStart(`${String((hh % 12) + (a === "PM" ? 12 : 0)).padStart(2, "0")}:${String(mm).padStart(2, "0")}`);
  const selStyle = { ...inputStyle, width: "auto", padding: "7px 8px", fontSize: 12 };
  const dateLabel = new Date(`${creator.dateKey}T00:00`).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
  const save = () => {
    const text = title.trim() || "Busy";
    if (asCommit) {
      onSaveCommit({ id: Date.now().toString(), text, checks: [], reminder: null, cal: { on: true, start, mins, color } });
    } else {
      onSaveEvent({ id: Date.now().toString(), text, day: creator.dateKey, start, mins, color, repeat });
    }
  };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 320, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(420px, 100%)", background: SURFACE, border: `1px solid ${LINE}`, borderTop: `2px solid ${RED}`, borderRadius: 14, padding: 18 }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Add to calendar</Eyebrow>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer" }}><X size={16} color={MUTED} /></button>
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, margin: "6px 0 10px" }}>{dateLabel}</p>
        <input autoFocus style={inputStyle} placeholder="Add title — e.g. Gym session" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        <div className="flex gap-2 flex-wrap items-center mt-3">
          <select style={selStyle} value={h12} onChange={(e) => setT(parseInt(e.target.value, 10), M, ap)}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select style={selStyle} value={M} onChange={(e) => setT(h12, parseInt(e.target.value, 10), ap)}>
            {[0, 15, 30, 45].map((n) => <option key={n} value={n}>{String(n).padStart(2, "0")}</option>)}
          </select>
          <select style={selStyle} value={ap} onChange={(e) => setT(h12, M, e.target.value)}>
            <option>AM</option><option>PM</option>
          </select>
          <span style={{ ...fontBody, color: MUTED, fontSize: 12 }}>for</span>
          <select style={selStyle} value={mins} onChange={(e) => setMins(e.target.value)}>
            {DUR_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {!asCommit && (
          <div className="flex gap-2 items-center mt-3">
            <span style={{ ...fontBody, color: MUTED, fontSize: 12 }}>Repeats</span>
            <select style={selStyle} value={repeat} onChange={(e) => setRepeat(e.target.value)}>
              <option value="once">Just this day</option>
              <option value="daily">Every day</option>
              <option value="weekly">Every week</option>
            </select>
          </div>
        )}
        <div className="flex items-center gap-1 mt-3">
          {Object.entries(CAL_COLORS).map(([k, col]) => (
            <button key={k} onClick={() => setColor(k)} title={k} aria-label={`Color ${k}`}
              style={{ width: 20, height: 20, borderRadius: 99, background: col.bg, cursor: "pointer", border: color === k ? `2px solid ${PAPER}` : `1px solid ${LINE}`, boxShadow: color === k ? `0 0 0 1px ${RED}` : "none" }} />
          ))}
        </div>
        <label className="flex items-center gap-2 mt-4" style={{ cursor: "pointer" }}>
          <input type="checkbox" checked={asCommit} onChange={(e) => setAsCommit(e.target.checked)} style={{ accentColor: RED, width: 16, height: 16 }} />
          <span style={{ ...fontBody, color: PAPER, fontSize: 12.5 }}>Also make this a commitment (daily — shows on your list with streaks)</span>
        </label>
        <div className="flex gap-2 mt-4">
          <Btn onClick={save} style={{ flex: 1, justifyContent: "center" }}><Plus size={14} /> Save</Btn>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

/* edit / delete a calendar event */
function CalEventEdit({ ev, onClose, onSave, onDelete }) {
  const [title, setTitle] = useState(ev.text);
  const [color, setColor] = useState(ev.color || "red");
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 320, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ width: "min(380px, 100%)", background: SURFACE, border: `1px solid ${LINE}`, borderTop: `2px solid ${RED}`, borderRadius: 14, padding: 18 }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Edit event</Eyebrow>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer" }}><X size={16} color={MUTED} /></button>
        </div>
        <input style={{ ...inputStyle, marginTop: 10 }} value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="flex items-center gap-1 mt-3">
          {Object.entries(CAL_COLORS).map(([k, col]) => (
            <button key={k} onClick={() => setColor(k)} aria-label={`Color ${k}`}
              style={{ width: 20, height: 20, borderRadius: 99, background: col.bg, cursor: "pointer", border: color === k ? `2px solid ${PAPER}` : `1px solid ${LINE}`, boxShadow: color === k ? `0 0 0 1px ${RED}` : "none" }} />
          ))}
        </div>
        <div className="flex gap-2 mt-4">
          <Btn onClick={() => onSave({ text: title.trim() || ev.text, color })} style={{ flex: 1, justifyContent: "center" }}>Save</Btn>
          <Btn variant="ghost" onClick={onDelete}><Trash2 size={14} /> Delete</Btn>
        </div>
      </div>
    </div>
  );
}

function HyroxCircuit({ snaps, addSnap, isDone, toggleDone, noteGet, noteSet, dayLabel = "Monday" }) {
  const thumbs = (label) => (snaps || []).filter((x) => x.type === "workout" && x.label === label).slice(0, 3);
  return (
    <div className="relative mt-4" style={{ paddingLeft: 26 }}>
      <div style={{ position: "absolute", left: 9, top: 8, bottom: 8, width: 2, background: `linear-gradient(${RED}, ${LINE})` }} />
      {HYROX.map((seg, i) => {
        const runLabel = `${dayLabel} · Run ${i + 1} (${seg.run})`;
        const stLabel = `${dayLabel} · ${seg.station}`;
        return (
        <div key={i} className="relative mb-5">
          <div className="flex items-center gap-3 mb-2">
            <div style={{ position: "absolute", left: -26, width: 20, height: 20, borderRadius: 99, background: INK, border: `2px solid ${RED}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div style={{ width: 6, height: 6, borderRadius: 99, background: SATIN }} />
            </div>
            <span style={{ ...fontDisplay, color: RED, fontSize: 12, letterSpacing: "0.2em" }} className="uppercase">Run</span>
            <span style={{ ...fontMono, color: PAPER, fontSize: 13 }}>{seg.run}</span>
            <span className="flex items-center gap-1" style={{ marginLeft: "auto" }}>
              {thumbs(runLabel).map((x) => <SnapThumb key={x.id} x={x} size={22} />)}
              <TinySnap onSave={(data, vid) => addSnap("workout", data, runLabel, vid)} />
              <DoneBox id={runLabel} isDone={isDone} toggleDone={toggleDone} />
            </span>
          </div>
          <div style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: "12px 14px" }}>
            <div className="flex items-center justify-between">
              <span style={{ ...fontDisplay, color: PAPER, fontSize: 16, letterSpacing: "0.04em" }} className="uppercase">{seg.station}</span>
              <span style={{ ...fontMono, color: MUTED, fontSize: 11 }}>STATION {i + 1}/4</span>
            </div>
            <div className="flex items-center justify-between gap-2" style={{ marginTop: 4 }}>
              <div style={{ ...fontBody, color: MUTED, fontSize: 13 }}>{seg.detail}</div>
              <div className="flex items-center gap-1" style={{ flexShrink: 0 }}>
                {thumbs(stLabel).map((x) => <SnapThumb key={x.id} x={x} size={22} />)}
                <TinySnap onSave={(data, vid) => addSnap("workout", data, stLabel, vid)} />
                <DoneBox id={stLabel} isDone={isDone} toggleDone={toggleDone} />
              </div>
            </div>
            <RowNote value={noteGet("train", stLabel)} onSave={(t) => noteSet("train", stLabel, t)} />
          </div>
        </div>
        );
      })}
    </div>
  );
}

function ExerciseRow({ ex, inSuperset, snaps, addSnap, dayLabel, isDone, toggleDone, noteGet, noteSet, grip }) {
  const label = `${dayLabel} · ${ex.name}`;
  const mine = (snaps || []).filter((x) => x.type === "workout" && x.label === label).slice(0, 3);
  return (
    <div style={{ background: inSuperset ? "transparent" : SURFACE, border: inSuperset ? "none" : `1px solid ${LINE}`, borderRadius: inSuperset ? 0 : 10, padding: "10px 12px" }}>
      <div className="flex items-center justify-between">
        <div className="flex items-start gap-2" style={{ minWidth: 0 }}>
        {grip && <span style={{ marginTop: 1 }}><Grip size={13} /></span>}
        <div style={{ minWidth: 0 }}>
          <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{ex.name}</div>
          <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{ex.note}</div>
          {mine.length > 0 && (
            <div className="flex gap-1 mt-1">
              {mine.map((x) => <SnapThumb key={x.id} x={x} />)}
            </div>
          )}
        </div>
        </div>
        <div className="flex items-center gap-2" style={{ marginLeft: 10 }}>
          <div style={{ ...fontMono, color: RED, fontSize: 12, whiteSpace: "nowrap" }}>
            {ex.sets} × {ex.reps}
          </div>
          <TinySnap onSave={(data, vid) => addSnap("workout", data, label, vid)} />
          <DoneBox id={label} isDone={isDone} toggleDone={toggleDone} />
        </div>
      </div>
      <RowNote value={noteGet("train", label)} onSave={(t) => noteSet("train", label, t)} />
    </div>
  );
}

function ExerciseList({ exercises, snaps, addSnap, dayLabel, isDone, toggleDone, noteGet, noteSet, onReorder }) {
  const groups = exerciseGroups(exercises);
  const rowProps = { snaps, addSnap, dayLabel, isDone, toggleDone, noteGet, noteSet };
  const canMove = !!onReorder && groups.length > 1;
  const block = (group) => group.length > 1 ? (
    <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderLeft: `3px solid ${RED}`, borderRadius: 10, overflow: "hidden" }}>
      <div className="flex items-center gap-1" style={{ ...fontDisplay, fontSize: 9, letterSpacing: "0.18em", color: RED, padding: "7px 12px 0" }}>
        {canMove && <Grip size={12} />}<Link2 size={10} /> SUPERSET · BACK TO BACK, THEN REST
      </div>
      {group.map((ex, gi) => (
        <React.Fragment key={gi}>
          {gi > 0 && (
            <div className="flex items-center" style={{ gap: 8, padding: "0 12px" }}>
              <div style={{ flex: 1, borderTop: `1px dashed ${LINE}` }} />
              <Link2 size={12} color={RED} />
              <div style={{ flex: 1, borderTop: `1px dashed ${LINE}` }} />
            </div>
          )}
          <ExerciseRow ex={ex} inSuperset {...rowProps} />
        </React.Fragment>
      ))}
    </div>
  ) : (
    <ExerciseRow ex={group[0]} grip={canMove} {...rowProps} />
  );
  if (!canMove) return <div className="mt-3 space-y-2">{groups.map((g, i) => <React.Fragment key={i}>{block(g)}</React.Fragment>)}</div>;
  return (
    <div className="mt-3">
      <DragList items={groups} keyOf={(g, i) => `${i}:${g.map((x) => x.name).join("|")}`}
        onMove={(a, b) => onReorder(flattenGroups(moveItem(groups, a, b)))}
        render={(g) => block(g)} />
      <div className="flex items-center justify-center gap-1" style={{ ...fontBody, color: MUTED, fontSize: 10.5, marginTop: 6 }}>Drag <Grip hint size={12} /> to reorder exercises and supersets</div>
    </div>
  );
}

/* small square icon button used by the editors */
const IconBtn = ({ onClick, label, children, disabled }) => (
  <button onClick={onClick} disabled={disabled} aria-label={label} title={label}
    style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 7, width: 28, height: 28, display: "inline-flex", alignItems: "center", justifyContent: "center", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.35 : 1, flexShrink: 0, padding: 0 }}>
    {children}
  </button>
);

/* ---------- workout editor: rename, reorder/swap, link supersets, add, start from scratch ---------- */
function WorkoutEditor({ day, onSave, onCancel, onRestore }) {
  const [focus, setFocus] = useState(day.focus || "");
  const [rows, setRows] = useState(() => ssFlags(day.exercises).map((x, i) => ({ ...x, _k: `${i}-${Math.random()}` })));
  const upd = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  /* swap two exercises but keep the superset links where they are — so swapping the two
     halves of a superset keeps them paired, just in the new order */
  const swap = (i, j) => {
    if (j < 0 || j >= rows.length) return;
    const a = rows.map((r) => ({ ...r }));
    const ssI = a[i].ss, ssJ = a[j].ss;
    [a[i], a[j]] = [a[j], a[i]];
    a[i].ss = ssI; a[j].ss = ssJ;
    setRows(a);
  };
  const remove = (i) => {
    const a = rows.map((r) => ({ ...r }));
    if (i > 0 && !a[i].ss) a[i - 1].ss = false;
    a.splice(i, 1);
    setRows(a);
  };
  const add = () => setRows([...rows, { name: "", sets: 3, reps: "10–12", note: "", ss: false, _k: `n-${Math.random()}` }]);
  const save = () => {
    const kept = rows.filter((r) => (r.name || "").trim());
    const out = kept.map((r, i) => {
      const { _k, ...x } = r;
      return { ...x, name: x.name.trim(), note: (x.note || "").trim(), ss: !!x.ss && i < kept.length - 1 };
    });
    onSave(focus.trim() || day.focus || "Workout", out);
  };
  const inGroup = (i) => rows[i]?.ss || (i > 0 && rows[i - 1]?.ss);
  const small = { ...inputStyle, padding: "7px 9px", fontSize: 12.5 };
  return (
    <div className="mt-3 space-y-2">
      <Field label="Workout name">
        <input style={small} value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="e.g. Chest & Biceps" />
      </Field>
      {rows.length === 0 && (
        <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, margin: "6px 0" }}>Blank workout — tap “Add exercise” to build it from scratch.</p>
      )}
      {rows.map((r, i) => (
        <React.Fragment key={r._k}>
          <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderLeft: `3px solid ${inGroup(i) ? RED : LINE}`, borderRadius: 10, padding: "9px 10px" }}>
            {(i === 0 || !rows[i - 1].ss) && r.ss && (
              <div className="flex items-center gap-1" style={{ ...fontDisplay, fontSize: 9, letterSpacing: "0.18em", color: RED, marginBottom: 6 }}>
                <Link2 size={10} /> SUPERSET · BACK TO BACK, THEN REST
              </div>
            )}
            <div className="flex items-center gap-2">
              <input style={{ ...small, fontWeight: 600 }} value={r.name} placeholder="Exercise name" onChange={(e) => upd(i, { name: e.target.value })} />
              <IconBtn label="Move up" onClick={() => swap(i, i - 1)} disabled={i === 0}><ChevronUp size={15} color={PAPER} /></IconBtn>
              <IconBtn label="Move down" onClick={() => swap(i, i + 1)} disabled={i === rows.length - 1}><ChevronDown size={15} color={PAPER} /></IconBtn>
              <IconBtn label="Remove exercise" onClick={() => remove(i)}><Trash2 size={13} color={MUTED} /></IconBtn>
            </div>
            <div className="flex items-center gap-2 mt-2">
              <input style={{ ...small, width: 52, textAlign: "center" }} value={r.sets} placeholder="sets" aria-label="Sets" onChange={(e) => upd(i, { sets: e.target.value })} />
              <span style={{ ...fontMono, color: MUTED, fontSize: 12 }}>×</span>
              <input style={{ ...small, width: 74, textAlign: "center" }} value={r.reps} placeholder="reps" aria-label="Reps" onChange={(e) => upd(i, { reps: e.target.value })} />
              <input style={small} value={r.note || ""} placeholder="Cue / note (optional)" onChange={(e) => upd(i, { note: e.target.value })} />
            </div>
          </div>
          {i < rows.length - 1 && (
            <div className="flex justify-center">
              <button onClick={() => upd(i, { ss: !r.ss })} className="flex items-center gap-1 uppercase"
                style={{ ...fontDisplay, fontSize: 9.5, letterSpacing: "0.12em", padding: "4px 10px", borderRadius: 99, cursor: "pointer",
                  background: r.ss ? "rgba(232,64,47,0.14)" : "transparent", color: r.ss ? RED : MUTED, border: `1px ${r.ss ? "solid" : "dashed"} ${r.ss ? RED : LINE}` }}>
                <Link2 size={11} /> {r.ss ? "Superset — tap to unlink" : "Superset with next"}
              </button>
            </div>
          )}
        </React.Fragment>
      ))}
      <div className="flex gap-2 flex-wrap pt-1">
        <Btn variant="ghost" onClick={add}><Plus size={14} /> Add exercise</Btn>
        {rows.length > 0 && <Btn variant="ghost" onClick={() => setRows([])}>Start from scratch</Btn>}
      </div>
      <div className="flex gap-2 pt-1">
        <Btn onClick={save} style={{ flex: 1, justifyContent: "center" }}><Check size={14} /> Save workout</Btn>
        <Btn variant="ghost" onClick={onCancel}>Cancel</Btn>
      </div>
      {onRestore && (
        <button onClick={onRestore} className="flex items-center gap-1"
          style={{ ...fontBody, color: MUTED, fontSize: 11.5, background: "none", border: "none", cursor: "pointer", padding: "4px 0" }}>
          <RotateCcw size={12} /> Restore the original workout
        </button>
      )}
    </div>
  );
}

/* ---------- meal plan editor: edit, reorder, add or remove any line ---------- */
const isPlanHead = (t) => /^[A-Z][A-Z \/&'\u2019-]{3,}$/.test(t);
const isPlanMeal = (t) => /^meal \d/i.test(t);
const renumberMeals = (rows) => {
  let n = 0;
  return rows.map((r) => {
    if (isPlanHead(r.t)) { n = 0; return r; }
    if (isPlanMeal(r.t)) { n++; return { ...r, t: r.t.replace(/^meal \d+/i, `Meal ${n}`) }; }
    return r;
  });
};
function MealPlanEditor({ plan, onSave, onCancel }) {
  const [rows, setRowsRaw] = useState(() => (plan || "").split("\n").map((x) => x.trim()).filter(Boolean).map((t, i) => ({ t, _k: `${i}-${Math.random()}` })));
  const setRows = (r) => setRowsRaw(renumberMeals(r));
  const upd = (i, t) => setRows(rows.map((r, j) => (j === i ? { ...r, t } : r)));
  const swap = (i, j) => { if (j < 0 || j >= rows.length) return; const a = [...rows]; [a[i], a[j]] = [a[j], a[i]]; setRows(a); };
  const remove = (i) => setRows(rows.filter((_, j) => j !== i));
  const nextMealNo = (i) => {
    let n = 0;
    for (let j = i; j >= 0; j--) { if (isPlanHead(rows[j].t)) break; if (isPlanMeal(rows[j].t)) n++; }
    return n + 1;
  };
  const insertMeal = (i) => { const a = [...rows]; a.splice(i + 1, 0, { t: `Meal ${nextMealNo(i)}: `, _k: `n-${Math.random()}` }); setRows(a); };
  const addEnd = (t) => setRows([...rows, { t, _k: `n-${Math.random()}` }]);
  const save = () => {
    const kept = rows.map((r) => r.t.trim()).filter(Boolean);
    const out = [];
    kept.forEach((t, i) => { if (i > 0 && isPlanHead(t)) out.push(""); out.push(t); });
    onSave(out.join("\n"));
  };
  const small = { ...inputStyle, padding: "7px 9px", fontSize: 12.5 };
  return (
    <div className="mt-3 space-y-2">
      <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, lineHeight: 1.5, margin: 0 }}>
        Lines starting with “Meal 1:”, “Meal 2:” get a checkbox. Section titles are ALL CAPS (e.g. TRAINING DAYS).
      </p>
      {rows.map((r, i) => {
        const head = isPlanHead(r.t), meal = isPlanMeal(r.t);
        return (
          <div key={r._k} className="flex items-center gap-2"
            style={{ background: head ? "transparent" : SURFACE, border: head ? "none" : `1px solid ${LINE}`, borderRadius: 10, padding: head ? "6px 0 0" : "7px 8px" }}>
            <textarea rows={meal || head ? 1 : 2} value={r.t} onChange={(e) => upd(i, e.target.value)}
              style={{ ...small, resize: "vertical", minHeight: 34, ...(head ? { ...fontDisplay, color: RED, letterSpacing: "0.12em" } : {}) }} />
            {meal && <IconBtn label="Add a meal below" onClick={() => insertMeal(i)}><Plus size={14} color={RED} /></IconBtn>}
            <IconBtn label="Move up" onClick={() => swap(i, i - 1)} disabled={i === 0}><ChevronUp size={15} color={PAPER} /></IconBtn>
            <IconBtn label="Move down" onClick={() => swap(i, i + 1)} disabled={i === rows.length - 1}><ChevronDown size={15} color={PAPER} /></IconBtn>
            <IconBtn label="Remove line" onClick={() => remove(i)}><Trash2 size={13} color={MUTED} /></IconBtn>
          </div>
        );
      })}
      <div className="flex gap-2 flex-wrap pt-1">
        <Btn variant="ghost" onClick={() => addEnd(`Meal ${rows.length ? nextMealNo(rows.length - 1) : 1}: `)}><Plus size={14} /> Meal</Btn>
        <Btn variant="ghost" onClick={() => addEnd("NEW SECTION")}><Plus size={14} /> Section</Btn>
        <Btn variant="ghost" onClick={() => addEnd("Note")}><Plus size={14} /> Note</Btn>
      </div>
      <div className="flex gap-2 pt-1">
        <Btn onClick={save} style={{ flex: 1, justifyContent: "center" }}><Check size={14} /> Save meal plan</Btn>
        <Btn variant="ghost" onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  );
}

/* ---------- "logging for" day picker — log up to 7 days late at full credit ---------- */
function LogDayPicker({ value, onChange, what }) {
  const [weekOff, setWeekOff] = useState(0);
  const strip = (off) => {
    const now = new Date();
    const endDelta = ((7 - now.getDay()) % 7) - 7 * off; /* next Sunday on/after today */
    return [...Array(8)].map((_, i) => {
      const delta = endDelta - 7 + i;
      const d = new Date(); d.setDate(d.getDate() + delta);
      const back = -delta;
      return { d, k: acctKey(d), i: back, ok: back >= 0 && back <= LATE_DAYS };
    });
  };
  const days = strip(weekOff);
  const canPrev = strip(weekOff + 1).some((o) => o.ok);
  const sel = days.find((o) => o.k === value) || logChoices().find((o) => o.k === value) || logChoices()[0];
  const fmt = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const arrow = (dis) => ({ background: "transparent", border: `1px solid ${LINE}`, borderRadius: 99, width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", cursor: dis ? "default" : "pointer", opacity: dis ? 0.3 : 1, padding: 0 });
  return (
    <Card style={{ padding: 14 }}>
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>Logging for</Eyebrow>
        <div className="flex items-center gap-2">
          <button onClick={() => canPrev && setWeekOff(weekOff + 1)} disabled={!canPrev} aria-label="Previous week" style={arrow(!canPrev)}><ChevronLeft size={15} color={PAPER} /></button>
          <span style={{ ...fontMono, color: MUTED, fontSize: 10.5, whiteSpace: "nowrap" }}>{fmt(days[0].d)} – {fmt(days[7].d)}</span>
          <button onClick={() => weekOff > 0 && setWeekOff(weekOff - 1)} disabled={weekOff === 0} aria-label="Next week" style={arrow(weekOff === 0)}><ChevronRight size={15} color={PAPER} /></button>
        </div>
      </div>
      <div className="mt-3" style={{ display: "grid", gridTemplateColumns: "repeat(8, minmax(0, 1fr))", gap: 4 }}>
        {days.map((o) => {
          const on = o.ok && o.k === sel.k;
          return (
            <button key={o.k} onClick={() => o.ok && onChange(o)} disabled={!o.ok} aria-pressed={on}
              title={o.i < 0 ? "Not here yet" : !o.ok ? "More than 7 days ago — locked" : undefined}
              style={{ minWidth: 0, textAlign: "center", padding: "7px 0 6px", borderRadius: 10, cursor: o.ok ? "pointer" : "default",
                background: on ? SATIN : "transparent", border: `1px solid ${on ? RED : LINE}`, color: on ? "#fff" : PAPER, opacity: o.ok ? 1 : 0.32 }}>
              <div style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.04em" }} className="uppercase">{o.d.toLocaleDateString("en-US", { weekday: "short" })}</div>
              <div style={{ ...fontMono, fontSize: 10.5, marginTop: 1 }}>{o.d.getDate()}</div>
              <div style={{ width: 4, height: 4, borderRadius: 99, margin: "3px auto 0", background: o.i === 0 ? (on ? "#fff" : RED) : "transparent" }} />
            </button>
          );
        })}
      </div>
      {sel.i > 0 ? (
        <p style={{ ...fontBody, color: PAPER, fontSize: 11.5, marginTop: 10, marginBottom: 0, borderLeft: `2px solid ${RED}`, paddingLeft: 8, lineHeight: 1.5 }}>
          Back-logging {sel.d.toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })} — every {what} you check counts for that day at full credit.
        </p>
      ) : (
        <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8, marginBottom: 0, lineHeight: 1.5 }}>
          Red dot = today. Forgot a day? Tap it — you can catch up to 7 days late.
        </p>
      )}
    </Card>
  );
}

/* ---------- client-side PDF export (brand header, letter size) ---------- */
const PD_LOGO_B64 = "iVBORw0KGgoAAAANSUhEUgAAA3AAAACgCAYAAABNPI5lAAAQAElEQVR4AeydB7wkVZX/76l+M/O6q1/3yv5FljADGIEBhEVFggyKGV3DsurKmlcF179hFQMYFkQFV8XEqv9VFtOqiBEXRcIoCGJEGYKgwACisgRf6O73Zrrr/H/39XtvOtxbdSt0fKc/VV1VN5x77rfSPTeVp+QnBISAEBACQkAICAEhIASEgBAQAiNBQAy4kThNw6qk6CUEhIAQEAJCQAgIASEgBIRAPwmIAddP2pKWEBACOwjInhAQAkJACAgBISAEhEBsAmLAxUYmEYSAEBACQmDQBCR9ISAEhIAQEAKrlYAYcKv1zEu+hYAQEAJCQAisTgKSayEgBITASBMQA26kT58oLwSEgBAQAkJACAgBIdA/ApKSEBg8ATHgBn8ORAMhIASEgBAQAkJACAgBISAExp1ARvkTAy4jkCJGCAgBISAEhIAQEAJCQAgIASHQawJiwPWa8HDKF62EgBAQAkJACAgBISAEhIAQGEECYsCN4EkTlYXAYAlI6kJACAgBISAEhIAQEAKDIiAG3KDIS7pCQAgIgdVIQPIsBISAEBACQkAIpCIgBlwqfBJZCAgBISAEhIAQ6BcBSUcICAEhIASUEgNOrgIhIASEgBAQAkJACAiBcScg+RMCY0NADLixOZWSESEgBISAEBACQkAICAEhIASyJzBcEsWAG67zIdoIASEgBISAEBACQkAICAEhIASsBMSAs6IZTg/RSggIASEgBISAEBACQkAICIHVS0AMuNV77iXnq4+A5FgICAEhIASEgBAQAkJgxAmIATfiJ1DUFwJCQAj0h4CkIgSEgBAQAkJACAwDATHghuEsiA5CQAgIASEgBMaZgORNCAgBISAEMiMgBlxmKEWQEBACQkAICAEhIASEQNYERJ4QEALtBMSAa+chR0JACAgBISAEhIAQEAJCQAiMB4GxzIUYcGN5WiVTQkAICAEhIASEgBAQAkJACIwjATHg+nVWJR0hIASEgBAQAkJACAgBISAEhEBKAmLApQQo0YVAPwhIGkJACAgBISAEhIAQEAJCQBMQA05TkFUICAEhML4EJGdCQAgIASEgBITAGBEQA26MTqZkRQgIASEgBIRAtgREmhAQAkJACAwbATHghu2MiD5CQAgIASEgBISAEBgHApIHISAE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";
function pdfClean(t) {
  return String(t).replace(/\u2192/g, "->").replace(/[^\x20-\x7E\u00B7\u00D7\u2013\u2014\u2018\u2019\u201C\u201D]/g, "");
}
const PDF_INK = [10, 10, 11], PDF_PAPER = [245, 245, 242], PDF_MUTED = [169, 169, 178], PDF_RED = [232, 64, 47], PDF_HAIR = [45, 45, 50];
const PD_LOGO_DARK_B64 = "iVBORw0KGgoAAAANSUhEUgAAA3AAAACgCAYAAABNPI5lAAAQAElEQVR4AeydCZwkRZX/42VVd88Mlww9M91d1T0wIOIwI+KNogwL6nqvB4qKBx6r4vFfL1ZFcRdlURDXVcHb1V3QRWTFFXVlOQZFR0QQZQBXVmDq6p5DzoGZ7q7K9/9Fn3VE5F1nv/pkVGXG8eLFN7My48WVjpKPEBACQkAICAEhIASEgBAQAkJACHQFATHguuI0daqSopcQEAJCQAgIASEgBISAEBACrSQgBlwraUteQkAILBKQPSEgBISAEBACQkAICIHQBMSAC41MEggBISAEhEC7CUj+QkAICAEhIASWKgEx4JbqmZdyCwEhIASEgBBYmgSk1EJACAiBriYgBlxXnz5RXggIASEgBISAEBACQqB1BCQnIdB+AmLAtf8ciAZCQAgIASEgBISAEBACQkAI9DqBhMonBlxCIEWMEBACQkAICAEhIASEgBAQAkKg2QTEgGs24c6UL1oJASEgBISAEBACQkAICAEh0IUExIDrwpMmKguB9hKQ3IWAEBACQkAICAEhIATaRUAMuHaRl3yFgBAQAkuRgJRZCAgBISAEhIAQiEVADLhY+CSxEBACQkAICAEh0CoCko8QEAJCQAgoJQacXAVCQAgIASEgBISAEBACvU5AyicEeoaAGHA9cyqlIEJACAgBISAEhIAQEAJCQAgkT6CzJIoB11nnQ7QRAkJACAgBISAEhIAQEAJCQAhYCYgBZ0XTmQGilRAQAkJACAgBISAEhIAQEAJLl4AYcEv33EvJlx4BKbEQEAJCQAgIASEgBIRAlxMQA67LT6CoLwSEgBBoDQHJRQgIASEgBISAEOgEAmLAdcJZEB2EgBAQAkJACPQyASmbEBACQkAIJEZADLjEUIogISAEhIAQEAJCQAgIgaQJiDwhIARqCYgBV8tDjoSAEBACQkAICAEhIASEgBDoDQI9WQox4HrytEqhhIAQEAJCQAgIASEgBISAEOhFAmLAteqsSj5CQAgIASEgBISAEBACQkAICIGYBMSAiwlQkguBVhCQPISAEBACQkAICAEhIASEgCYgBpymIE4ICAEh0LsEpGRCQAgIASEgBIRADxEQA66HTqYURQgIASEgBIRAsgREmhAQAkJACHQaATHgOu2MiD5CQAgIASEgBISAEOgFAlIGISAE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";
const pdfPal = (light) => light
  ? { bg: [255, 255, 255], text: [28, 28, 30], muted: [112, 112, 118], hair: [222, 222, 224], logo: PD_LOGO_DARK_B64 }
  : { bg: PDF_INK, text: PDF_PAPER, muted: PDF_MUTED, hair: PDF_HAIR, logo: PD_LOGO_B64 };
function pdfDecorate(doc, pal) {
  doc.setFillColor(pal.bg[0], pal.bg[1], pal.bg[2]); doc.rect(0, 0, 612, 792, "F");
  doc.setDrawColor(pal.hair[0], pal.hair[1], pal.hair[2]); doc.setLineWidth(0.7); doc.line(54, 748, 558, 748);
  try { doc.addImage("data:image/png;base64," + pal.logo, "PNG", 54, 756, 105, 19); } catch (e) {}
  doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(pal.muted[0], pal.muted[1], pal.muted[2]);
  doc.text(String(doc.getNumberOfPages()), 558, 769, { align: "right" });
}
function pdfDoc(title, subtitle, light) {
  const pal = pdfPal(light);
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  pdfDecorate(doc, pal);
  doc.setFont("helvetica", "bold"); doc.setFontSize(21); doc.setTextColor(pal.text[0], pal.text[1], pal.text[2]);
  doc.text(pdfClean(title).toUpperCase(), 54, 76);
  doc.setFillColor(PDF_RED[0], PDF_RED[1], PDF_RED[2]); doc.rect(54, 86, 108, 3, "F");
  const st = { doc, y: 112, pal };
  if (subtitle) {
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(pal.muted[0], pal.muted[1], pal.muted[2]);
    const ls = doc.splitTextToSize(pdfClean(subtitle), 504);
    doc.text(ls, 54, st.y);
    st.y += ls.length * 13 + 10;
  }
  return st;
}
function pdfLine(st, txt, o = {}) {
  if (st.y > 722) { st.doc.addPage(); pdfDecorate(st.doc, st.pal); st.y = 64; }
  const doc = st.doc;
  doc.setFont("helvetica", o.bold ? "bold" : "normal");
  doc.setFontSize(o.size || 10);
  if (o.red) doc.setTextColor(PDF_RED[0], PDF_RED[1], PDF_RED[2]);
  else if (o.muted) doc.setTextColor(st.pal.muted[0], st.pal.muted[1], st.pal.muted[2]);
  else doc.setTextColor(st.pal.text[0], st.pal.text[1], st.pal.text[2]);
  const lines = doc.splitTextToSize(pdfClean(txt), o.indent ? 480 : 504);
  doc.text(lines, o.indent ? 76 : 54, st.y);
  if (o.bullet) { doc.setFillColor(PDF_RED[0], PDF_RED[1], PDF_RED[2]); doc.circle(66, st.y - 3, 1.8, "F"); }
  st.y += lines.length * (o.size || 10) * 1.45 + (o.gap ?? 5);
}
/* ---------- Save to Photos: the same content as the PDFs, drawn as one tall image ----------
   On iPhone this opens the share sheet, where "Save Image" puts it in Photos. Elsewhere it downloads a PNG. */
const IMG_LOGOS = {};
if (typeof Image !== "undefined") {
  [["dark", PD_LOGO_B64], ["light", PD_LOGO_DARK_B64]].forEach(([k, b]) => { const im = new Image(); im.src = "data:image/png;base64," + b; IMG_LOGOS[k] = im; });
}
let IMG_MCTX = null;
const imgCtx = () => IMG_MCTX || (IMG_MCTX = document.createElement("canvas").getContext("2d"));
const imgFont = (size, bold) => `${bold ? 700 : 400} ${size}px Inter, Helvetica, Arial, sans-serif`;
function imgWrap(txt, font, width) {
  const ctx = imgCtx(); ctx.font = font;
  const out = [];
  String(txt).split("\n").forEach((para) => {
    let line = "";
    para.split(/\s+/).filter(Boolean).forEach((w) => {
      const tryL = line ? line + " " + w : w;
      if (ctx.measureText(tryL).width <= width || !line) line = tryL;
      else { out.push(line); line = w; }
    });
    out.push(line);
  });
  return out;
}
function imgDoc(title, subtitle, light) {
  const pal = pdfPal(light);
  const st = { img: true, light, pal, title, ops: [], y: 112 };
  if (subtitle) {
    const f = imgFont(9.5); const ls = imgWrap(subtitle, f, 504);
    st.ops.push({ lines: ls, x: 54, y: st.y, font: f, color: pal.muted, lh: 13 });
    st.y += ls.length * 13 + 10;
  }
  return st;
}
function imgLine(st, txt, o = {}) {
  const size = o.size || 10; const f = imgFont(size, o.bold); const lh = size * 1.45;
  const ls = imgWrap(txt, f, o.indent ? 480 : 504);
  st.ops.push({ lines: ls, x: o.indent ? 76 : 54, y: st.y, font: f, lh, bullet: o.bullet,
    color: o.red ? PDF_RED : o.muted ? st.pal.muted : st.pal.text });
  st.y += ls.length * lh + (o.gap ?? 5);
}
function imgSave(st, name) {
  const H = Math.ceil(st.y + 64);
  const S = Math.max(1, Math.min(3, Math.sqrt(16000000 / (612 * H)))); /* stay under iPhone's canvas size limit */
  const cv = document.createElement("canvas");
  cv.width = Math.round(612 * S); cv.height = Math.round(H * S);
  const ctx = cv.getContext("2d"); ctx.scale(S, S);
  const rgb = (c) => `rgb(${c[0]},${c[1]},${c[2]})`;
  ctx.fillStyle = rgb(st.pal.bg); ctx.fillRect(0, 0, 612, H);
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = rgb(st.pal.text); ctx.font = "600 23px Oswald, Helvetica, Arial, sans-serif";
  ctx.fillText(String(st.title).toUpperCase(), 54, 76);
  ctx.fillStyle = rgb(PDF_RED); ctx.fillRect(54, 86, 108, 3);
  st.ops.forEach((op) => {
    ctx.font = op.font; ctx.fillStyle = rgb(op.color);
    op.lines.forEach((l, i) => ctx.fillText(l, op.x, op.y + i * op.lh));
    if (op.bullet) { ctx.fillStyle = rgb(PDF_RED); ctx.beginPath(); ctx.arc(66, op.y - 3, 1.8, 0, Math.PI * 2); ctx.fill(); }
  });
  ctx.strokeStyle = rgb(st.pal.hair); ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(54, H - 44); ctx.lineTo(558, H - 44); ctx.stroke();
  const logo = IMG_LOGOS[st.light ? "light" : "dark"];
  if (logo && logo.complete && logo.naturalWidth) { try { ctx.drawImage(logo, 54, H - 36, 105, 19); } catch (e) {} }
  const url = cv.toDataURL("image/png");
  let file = null;
  try {
    const bin = atob(url.split(",")[1]); const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    file = new File([arr], name + ".png", { type: "image/png" });
  } catch (e) {}
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  if (file && mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    navigator.share({ files: [file] }).catch(() => {});
    return;
  }
  const a = document.createElement("a"); a.href = url; a.download = name + ".png";
  document.body.appendChild(a); a.click(); a.remove();
}

function downloadSplitPdf(activeSplit, isCustom, light, preview) {
  const img = preview === "image"; const L = img ? imgLine : pdfLine;
  const st = (img ? imgDoc : pdfDoc)("Weekly Training Split",
    "pdray / performance · Swap any exercise for a similar one that hits the same muscle — these are guidelines to look, feel, and perform better. Intensity and consistency matter most.", light);
  activeSplit.forEach((d) => {
    L(st, `${d.day.toUpperCase()} — ${d.focus.toUpperCase()}`, { red: true, bold: true, size: 12, gap: 4 });
    if (d.hyrox) {
      HYROX.forEach((h) => L(st, `Run ${h.run} -> ${h.station} · ${h.detail}`, { indent: true, bullet: true, gap: 3 }));
    }
    if (d.exercises && d.exercises.length) {
      d.exercises.forEach((ex) => {
        L(st, `${ex.name} — ${ex.sets} × ${ex.reps}`, { indent: true, bullet: true, gap: 0.5 });
        if (ex.note) L(st, ex.note, { indent: true, muted: true, size: 8.5, gap: 4 });
      });
    }
    if ((!d.exercises || !d.exercises.length) && !d.hyrox) {
      L(st, d.tag || (d.day === "Sunday" ? "Full rest — walk, stretch, sleep, hydrate. Recovery is where the growth happens." : `${d.focus} session.`), { indent: true, muted: true });
    }
    st.y += 8;
  });
  const caItems = cardioAbs.hidden ? [] : cardioAbs.items || [];
  if (caItems.length) {
    L(st, "CARDIO & ABS", { red: true, bold: true, size: 12, gap: 4 });
    caItems.forEach((x) => L(st, x.desc ? `${x.title} — ${x.desc}` : x.title, { indent: true, bullet: true }));
  }
  if (img) return imgSave(st, "pd-workout-plan");
  if (preview) return st.doc.output("bloburl");
  st.doc.save("pd-workout-plan.pdf");
}
function downloadDietPdf(dietPlan, prefs, profile, light, preview) {
  const img = preview === "image"; const L = img ? imgLine : pdfLine;
  const st = (img ? imgDoc : pdfDoc)("Weekly Meal Plan",
    `pdray / performance · Goal: ${prefs.dietGoal} · ${prefs.mealsPerDay} meals per day${profile?.weightLb ? ` · ${profile.weightLb} lb` : ""}`, light);
  dietPlan.split("\n").forEach((ln) => {
    const t = ln.trim();
    if (!t) { st.y += 5; return; }
    if (/^[A-Z][A-Z \/&'\u2019-]{3,}$/.test(t)) { st.y += 4; L(st, t, { red: true, bold: true, size: 12, gap: 4 }); }
    else if (/^meal \d/i.test(t)) L(st, t, { indent: true, bullet: true, gap: 3 });
    else L(st, t, { gap: 4 });
  });
  if (img) return imgSave(st, "pd-meal-plan");
  if (preview) return st.doc.output("bloburl");
  st.doc.save("pd-meal-plan.pdf");
}
function downloadCommitPdf(commitments, info, light, preview) {
  const img = preview === "image"; const L = img ? imgLine : pdfLine;
  const when = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  const st = (img ? imgDoc : pdfDoc)("My Commitments", `pdray / performance · ${when} · Check it off daily, protect the streak.`, light);
  commitments.forEach((c) => {
    L(st, c.text, { bullet: true, indent: true, bold: true, size: 11, gap: 2 });
    const x = info(c);
    L(st, x, { indent: true, muted: true, size: 9, gap: 9 });
  });
  if (img) return imgSave(st, "pd-commitments");
  if (preview) return st.doc.output("bloburl");
  st.doc.save("pd-commitments.pdf");
}

/* ---------- voice → split: turn spoken directions into a weekly split (works offline) ---------- */
const VP_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const VP_NUM = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60 };
const VP_FOCUS = new Set(["chest", "back", "legs", "leg", "shoulders", "shoulder", "arms", "arm", "biceps", "bicep", "triceps", "tricep", "bis", "tris", "push", "pull", "upper", "lower", "body", "full", "cardio", "hyrox", "crossfit", "conditioning", "glutes", "glute", "hamstrings", "quads", "core", "abs", "delts", "traps", "lats", "calves", "light", "heavy", "and", "&", "plus", "day", "a", "the", "is", "be", "will", "it's", "its", "for", "do", "focus", "workout", "session", "power", "strength", "endurance", "mobility", "hiit", "run", "running", "engine"]);
const VP_FILL = /^(?:(?:and|then|next|so|okay|ok|um|uh|also|after that|followed by|start(?:ing)? (?:off )?with|begin(?:ning)? with|first(?: up)?|finish(?:ing)? (?:off )?with|end(?:ing)? with|last(?:ly)?|i want(?: to do)?|i'd like(?: to do)?|let's do|lets do|we'll do|we will do|we're doing|gonna do|going to do|do|does|doing|some|a|an|the|for|of|with|go|hit)\b[\s,.:;-]*)+/i;
const VP_TAIL = /[\s,.:;-]*\b(?:and|then|for|of|with|at|to|on|each|reps?|sets?)\s*$/i;

function vpNorm(t) {
  let s = ` ${String(t || "").toLowerCase()} `
    .replace(/[“”"]/g, " ")
    .replace(/(\d)\s*[x×]\s*(\d)/g, "$1 by $2")
    .replace(/\b(\d+)\s*-\s*(\d+)\b/g, "$1 to $2")
    .replace(/\b(?:super set|super-set|supersetted|super setted)\b/g, "superset");
  s = s.replace(/\b([a-z]+)\b/g, (w) => (w in VP_NUM ? String(VP_NUM[w]) : w));
  s = s.replace(/\b(20|30|40|50|60) ([1-9])\b/g, (_, a, b) => String(+a + +b));
  return s.replace(/\s+/g, " ").trim();
}
const vpTitle = (n) => n.replace(/\s+/g, " ").trim().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Db|Rdl|Ez|Bb)\b/g, (m) => m.toUpperCase());
const vpClean = (n) => {
  let x = n.replace(/[,.;:!?]/g, " ").replace(/\s+/g, " ").trim();
  let prev;
  do { prev = x; x = x.replace(VP_FILL, "").replace(VP_TAIL, "").trim(); } while (x !== prev);
  return x;
};
/* sets/reps phrases: "4 sets of 8 to 12", "3 by 10", "3 sets 12 reps", "12 reps", "to failure" */
const VP_SR = /\b(?:for\s+)?(?:(\d+)\s*(?:sets?|rounds?)\s*(?:of\s*|by\s*|at\s*|for\s*|with\s*)?(?:(\d+)(?:\s*(?:to|through|or)\s*(\d+))?\s*(?:reps?|repetitions)?|(?:to\s+)?failure)|(\d+)\s*by\s*(\d+)(?:\s*(?:to|or)\s*(\d+))?\s*(?:reps?)?|(\d+)(?:\s*(?:to|or)\s*(\d+))?\s*(?:reps?|repetitions)|(\d+)\s*(?:min(?:ute)?s?|miles?|mi)|(to failure))\b/g;

function vpParseDay(text) {
  let s = text.trim().replace(/^(?:[,.:;-]|\b(?:i want to do|i want to|i want|i'd like to do|let's do|lets do|we'll do|we will do|i'll do|gonna be|going to be|it's|its|is|will be|do|we're doing|i'm doing|doing)\b)\s*/g, "").trim();
  /* focus = leading run of body-part / training words */
  const words = s.split(" ");
  let k = 0;
  while (k < words.length && VP_FOCUS.has(words[k].replace(/[,.:;]/g, ""))) k++;
  let focusWords = words.slice(0, k).filter((w) => !/^(is|be|will|it's|its|do|for|a|the)$/.test(w.replace(/[,.:;]/g, "")));
  while (focusWords.length && /^(and|&|plus|day)$/.test(focusWords[focusWords.length - 1].replace(/[,.:;]/g, ""))) {
    if (/^day$/.test(focusWords[focusWords.length - 1].replace(/[,.:;]/g, ""))) break;
    focusWords.pop();
  }
  let focus = focusWords.join(" ").replace(/[,.:;]/g, "").replace(/\bday\b\s*$/, "").replace(/\s+/g, " ").trim();
  if (focus.split(" ").length > 6) focus = "";
  const rest = words.slice(k).join(" ");
  const isRest = /\b(rest|off|recovery|recover|nothing|chill)\b/.test(s) && !/\d/.test(rest);
  if (isRest && !VP_SR.test(rest)) { VP_SR.lastIndex = 0; return { focus: "Rest", exercises: [] }; }
  VP_SR.lastIndex = 0;

  /* walk the sets/reps phrases: the words before each one name an exercise */
  const ex = [];
  let last = 0, m;
  const chunks = [];
  while ((m = VP_SR.exec(rest))) {
    chunks.push({ name: rest.slice(last, m.index), m });
    last = m.index + m[0].length;
  }
  if (rest.slice(last).trim()) chunks.push({ name: rest.slice(last), m: null });
  /* names with no numbers but split by "then"/commas become separate exercises */
  for (let i = 0; i < chunks.length - 1; i++) {
    if (!vpClean(chunks[i].name) && chunks[i].m && !chunks[i + 1].m) { chunks[i + 1].m = chunks[i].m; chunks[i].m = null; }
  }
  const expanded = [];
  chunks.forEach((c) => {
    const parts = c.name.split(/,|\bthen\b|\bnext\b|\bfollowed by\b|\bafter that\b|\band then\b/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) { if (c.m && expanded.length) expanded[expanded.length - 1].m = expanded[expanded.length - 1].m || c.m; return; }
    parts.forEach((p, i) => expanded.push({ name: p, m: i === parts.length - 1 ? c.m : null }));
  });
  const sr = (mm) => {
    if (!mm) return { sets: 3, reps: "10–12" };
    if (/failure/.test(mm[0]) && !mm[2]) return { sets: +(mm[1] || 3), reps: "to failure" };
    if (mm[1]) return { sets: +mm[1], reps: mm[2] ? (mm[3] ? `${mm[2]}–${mm[3]}` : mm[2]) : "10–12" };
    if (mm[4]) return { sets: +mm[4], reps: mm[6] ? `${mm[5]}–${mm[6]}` : mm[5] };
    if (mm[7]) return { sets: 3, reps: mm[8] ? `${mm[7]}–${mm[8]}` : mm[7] };
    if (mm[9]) return { sets: 1, reps: mm[0].replace(/^for\s+/, "").trim() };
    if (mm[10]) return { sets: 3, reps: "to failure" };
    return { sets: 3, reps: "10–12" };
  };
  expanded.forEach((c) => {
    let raw = c.name.trim();
    const { sets, reps } = sr(c.m);
    /* "superset X with/and Y" · "X superset with Y" · "superset with Y" (links to previous) */
    const lead = raw.match(/^(?:.*?\b)?superset(?:ted)?\b\s*(?:it\s*)?(.*)$/);
    if (/\bsuperset/.test(raw)) {
      const before = raw.split(/\bsuperset(?:ted)?\b/)[0];
      const after = raw.split(/\bsuperset(?:ted)?\b/).slice(1).join(" ");
      const bClean = vpClean(before);
      const afterParts = after.replace(/^\s*(?:it\s*)?(?:with|and|to)\b/, "").split(/\bwith\b|\band\b/).map(vpClean).filter(Boolean);
      const names = [];
      if (!afterParts.length && bClean) {
        names.push(...before.replace(/\b(?:as|in|for)\s+a\s*$/, "").split(/\band\b|\bwith\b/).map(vpClean).filter(Boolean));
      } else {
        if (bClean) names.push(bClean);
        names.push(...afterParts);
      }
      if (!bClean && afterParts.length === 1 && ex.length) {
        ex[ex.length - 1].ss = true;
        ex.push({ name: vpTitle(afterParts[0]), sets, reps, note: "", ss: false });
        return;
      }
      if (names.length === 1 && ex.length) { ex[ex.length - 1].ss = true; ex.push({ name: vpTitle(names[0]), sets, reps, note: "", ss: false }); return; }
      names.forEach((n, i) => ex.push({ name: vpTitle(n), sets, reps, note: "", ss: i < names.length - 1 }));
      return;
    }
    const asSS = raw.match(/^(.*)\b(?:as a|in a)\s+superset\b/);
    const name = vpClean(raw);
    if (!name || name.length < 3) {
      if (ex.length && c.m) { const p = ex[ex.length - 1]; p.sets = sets; p.reps = reps; }
      return;
    }
    ex.push({ name: vpTitle(name), sets, reps, note: "", ss: false });
  });
  return { focus: focus ? vpTitle(focus.replace(/\bbis\b/, "biceps").replace(/\btris\b/, "triceps")).replace(/\s+(?:And|&|Plus)\s+/g, " & ") : "", exercises: ex };
}

/* full transcript → { days: { Monday: {...} }, mentioned: [...] } */
function parseSpokenSplit(transcript) {
  const s = vpNorm(transcript);
  const re = /\b(?:on\s+)?(mondays?|tuesdays?|wednesdays?|thursdays?|fridays?|saturdays?|sundays?)\b/g;
  const hits = [];
  let m;
  while ((m = re.exec(s))) {
    if (/(?:same as|like|copy|repeat|as)\s*$/.test(s.slice(Math.max(0, m.index - 12), m.index))) continue;
    hits.push({ day: m[1].replace(/s$/, ""), start: m.index, end: m.index + m[0].length });
  }
  const out = {};
  hits.forEach((h, i) => {
    const seg = s.slice(h.end, i + 1 < hits.length ? hits[i + 1].start : s.length).replace(/^[\s,.:;-]*(?:is|will be|i'll do|we'll do|do|:)?\s*/, "").trim();
    const day = h.day[0].toUpperCase() + h.day.slice(1);
    if ((!seg || /^(?:and|&|plus|or|,)$/.test(seg)) && i + 1 < hits.length) { out[day] = { sameAsNext: true }; return; }
    const same = seg.match(/^(?:same as|repeat|copy|again like)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
    if (same) { out[day] = { sameAs: same[1][0].toUpperCase() + same[1].slice(1) }; return; }
    const parsed = vpParseDay(seg);
    if (out[day] && out[day].exercises) { out[day].exercises.push(...parsed.exercises); if (!out[day].focus) out[day].focus = parsed.focus; }
    else out[day] = parsed;
  });
  /* "monday and thursday legs …" → both days share it */
  const names = Object.keys(out);
  for (let i = names.length - 1; i >= 0; i--) {
    const d = names[i];
    if (out[d].sameAsNext) { const nxt = names[i + 1]; out[d] = nxt ? { ...out[nxt], exercises: (out[nxt].exercises || []).map((x) => ({ ...x })) } : { focus: "", exercises: [] }; }
  }
  names.forEach((d) => {
    if (out[d].sameAs && out[out[d].sameAs]) { const src = out[out[d].sameAs]; out[d] = { focus: src.focus, exercises: (src.exercises || []).map((x) => ({ ...x })) }; }
    else if (out[d].sameAs) out[d] = { focus: "", exercises: [], sameAsCurrent: out[d].sameAs };
  });
  return { days: out, mentioned: names };
}


/* turn a parsed voice transcript into a full 7-day split */
function buildVoiceSplit(parsed, currentDays, keepOthers) {
  return VP_DAYS.map((day) => {
    const p = parsed.days[day];
    const cur = (currentDays || []).find((d) => d.day === day);
    const copy = (c) => ({ day, focus: c?.focus || "Rest", notes: "", hyrox: !!c?.hyrox, tag: c?.hyrox ? c.tag : undefined, exercises: (c?.exercises || []).map((x) => ({ ...x })) });
    if (p && p.sameAsCurrent) return copy((currentDays || []).find((d) => d.day === p.sameAsCurrent));
    if (p) {
      const ex = p.exercises || [];
      return { day, focus: p.focus || (ex.length === 1 ? ex[0].name : ex.length ? "Workout" : "Rest"), notes: "", exercises: ex };
    }
    if (keepOthers && cur) return copy(cur);
    return { day, focus: "Rest", notes: "", exercises: [] };
  });
}

/* ---------- talk through your split: dictate → preview → apply ---------- */
function VoiceSplitBuilder({ currentDays, onApply, aiPlatform }) {
  const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  const [text, setText] = useState("");
  const [listening, setListening] = useState(false);
  const [err, setErr] = useState("");
  const [keep, setKeep] = useState(true);
  const rec = useRef(null);
  const committed = useRef("");
  const wantOn = useRef(false);
  const startRec = () => {
    if (!SR) return;
    setErr("");
    const r = new SR();
    r.lang = navigator.language || "en-US";
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let session = "";
      for (let i = 0; i < e.results.length; i++) session += e.results[i][0].transcript + (e.results[i].isFinal ? " " : "");
      setText(`${committed.current}${session}`.replace(/\s+/g, " ").trimStart());
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { setErr("Microphone is blocked — allow mic access for this site, or tap the text box and use the 🎤 on your keyboard."); wantOn.current = false; }
      else if (e.error !== "no-speech" && e.error !== "aborted") setErr("Voice paused — tap the mic to keep going.");
    };
    r.onend = () => {
      setText((t) => { committed.current = t ? `${t.trim()} ` : ""; return t; });
      if (wantOn.current) { try { r.start(); return; } catch (x) {} }
      setListening(false);
    };
    rec.current = r;
    wantOn.current = true;
    try { r.start(); setListening(true); } catch (x) { setErr("Couldn't start the mic — try again."); }
  };
  const stopRec = () => { wantOn.current = false; try { rec.current && rec.current.stop(); } catch (x) {} setListening(false); };
  useEffect(() => () => { wantOn.current = false; try { rec.current && rec.current.abort(); } catch (x) {} }, []);
  const toggle = () => {
    if (listening) { stopRec(); return; }
    committed.current = text ? `${text.trim()} ` : "";
    startRec();
  };
  const parsed = text.trim() ? parseSpokenSplit(text) : { days: {}, mentioned: [] };
  const preview = parsed.mentioned.length ? buildVoiceSplit(parsed, currentDays, keep) : [];
  const platform = getPlatform(aiPlatform);
  const PLogo = platform.Logo;
  const aiPrompt = `Act as my PDray Performance coach. Here are my spoken directions for my weekly training split (voice-transcribed, so expect a few typos):\n"""${text.trim()}"""\nOrganize them into a complete 7-day split and write out every workout: exercises in order, sets x reps, and which exercises are supersets (the first exercise of a session is usually solo). Keep everything I asked for and fill any gaps sensibly.\nThen output the split once as a single JSON code block in exactly this shape: {"summary":"why this split fits","days":[{"day":"Monday","focus":"Chest & Biceps","notes":"one short line","exercises":[{"name":"Incline dumbbell press","sets":4,"reps":"8–12","note":"","ss":false}]}]} — "ss": true means it's supersetted with the NEXT exercise. Include all 7 days; rest days get "focus":"Rest" and an empty exercises list.\nFinish by telling me to copy that JSON, open https://pdrayday.github.io/pd-performance/ on the Train tab, tap "Refresh from AI", paste it, and hit "Apply to app".`;
  return (
    <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 12, padding: 14 }}>
      <div className="flex items-center gap-3">
        <button onClick={SR ? toggle : undefined} aria-label={listening ? "Stop recording" : "Record your split"} disabled={!SR}
          style={{ width: 52, height: 52, borderRadius: 99, flexShrink: 0, border: "none", cursor: SR ? "pointer" : "default", background: listening ? "#fff" : SATIN,
            display: "flex", alignItems: "center", justifyContent: "center", opacity: SR ? 1 : 0.4,
            boxShadow: listening ? "0 0 0 6px rgba(226,4,41,0.35), 0 0 0 12px rgba(226,4,41,0.15)" : "0 4px 14px rgba(226,4,41,0.4)", transition: "box-shadow .3s ease" }}>
          {listening ? <span style={{ width: 16, height: 16, borderRadius: 3, background: SATIN }} /> : <Mic size={22} color="#fff" />}
        </button>
        <div style={{ minWidth: 0 }}>
          <div style={{ ...fontDisplay, color: PAPER, fontSize: 14, letterSpacing: "0.08em" }} className="uppercase">{listening ? "Listening… tap to stop" : "Talk through your split"}</div>
          <div style={{ ...fontBody, color: MUTED, fontSize: 11.5, lineHeight: 1.45 }}>
            {SR ? "Say each day, then the exercises with sets × reps and any supersets." : "Tap the box below and use the 🎤 on your keyboard to dictate."}
          </div>
        </div>
      </div>
      <textarea value={text} onChange={(e) => { setText(e.target.value); committed.current = e.target.value ? `${e.target.value.trim()} ` : ""; }}
        rows={4} placeholder={"e.g. “Monday chest and biceps: incline dumbbell press 4 sets of 8 to 12, then superset flat bench with barbell curls 4 sets of 10. Tuesday back and triceps… Sunday rest.”"}
        style={{ ...inputStyle, marginTop: 12, resize: "vertical", fontSize: 13, lineHeight: 1.5 }} />
      {err && <p style={{ ...fontBody, color: RED, fontSize: 11.5, margin: "6px 0 0" }}>{err}</p>}
      {preview.length > 0 && (
        <div className="mt-3">
          <div className="flex items-center justify-between gap-2">
            <span style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.16em" }} className="uppercase">Preview</span>
            <label className="flex items-center gap-2" style={{ ...fontBody, color: MUTED, fontSize: 11.5, cursor: "pointer" }}>
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep days I didn't mention
            </label>
          </div>
          <div className="mt-2 space-y-2">
            {preview.map((d) => {
              const said = parsed.mentioned.includes(d.day);
              const groups = exerciseGroups(d.exercises);
              return (
                <div key={d.day} style={{ background: SURFACE2, border: `1px solid ${said ? RED : LINE}`, borderRadius: 10, padding: "8px 10px", opacity: said ? 1 : 0.6 }}>
                  <div className="flex items-center justify-between gap-2">
                    <span style={{ ...fontDisplay, color: PAPER, fontSize: 12.5, letterSpacing: "0.06em" }} className="uppercase">
                      <span style={{ ...fontMono, color: MUTED, fontSize: 10.5, marginRight: 8 }}>{d.day.slice(0, 3).toUpperCase()}</span>{d.focus}
                    </span>
                    {!said && <span style={{ ...fontBody, color: MUTED, fontSize: 10 }}>{keep ? "unchanged" : "rest"}</span>}
                  </div>
                  {said && groups.length > 0 && (
                    <div className="mt-1">
                      {groups.map((g, gi) => (
                        <div key={gi} style={{ borderLeft: g.length > 1 ? `2px solid ${RED}` : "none", paddingLeft: g.length > 1 ? 8 : 0, margin: "4px 0" }}>
                          {g.length > 1 && <div style={{ ...fontDisplay, color: RED, fontSize: 8.5, letterSpacing: "0.16em" }}>SUPERSET</div>}
                          {g.map((x, xi) => (
                            <div key={xi} className="flex justify-between gap-2" style={{ ...fontBody, fontSize: 12, color: PAPER }}>
                              <span>{x.name}</span><span style={{ ...fontMono, color: RED, whiteSpace: "nowrap" }}>{x.sets} × {x.reps}</span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8, lineHeight: 1.5 }}>Anything not quite right? Fix the text above, or apply and tweak any day with Edit workout.</p>
        </div>
      )}
      <div className="flex gap-2 flex-wrap mt-3">
        <Btn onClick={() => { if (listening) stopRec(); onApply(buildVoiceSplit(parsed, currentDays, keep)); setText(""); committed.current = ""; }} disabled={!preview.length}>
          <Check size={14} /> Apply to my split
        </Btn>
        <Btn variant="ghost" disabled={!text.trim()} onClick={() => window.open(aiLink(aiPlatform, aiPrompt), "_blank")}>
          <PLogo s={14} /> Have {platform.name} write it out
        </Btn>
      </div>
    </div>
  );
}

function WorkoutsTab({ trainerMode, videos, addVideo, removeVideo, customSplit, setCustomSplit, profile, snaps, addSnap, isDone: isDoneAt, toggleDone: toggleDoneAt, noteGet: noteGetAt, noteSet: noteSetAt, doneLog, setDoneMany, coachPhone }) {
  useAcctWindow();
  const edits = useSplitEdits();
  const [logDk, setLogDk] = useState(() => acctKey(new Date()));
  const [editDay, setEditDay] = useState(null);
  const isDone = (id) => isDoneAt(id, logDk);
  const toggleDone = (id) => toggleDoneAt(id, logDk);
  const noteGet = (kind, key) => noteGetAt(kind, key, logDk);
  const noteSet = (kind, key, val) => noteSetAt(kind, key, val, logDk);
  const trainPctOver = (n) => {
    let exp = 0, got = 0, counted = 0;
    for (let i = 0; i < n; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      if (!dayCounts(d)) continue;
      counted++;
      const wd = d.toLocaleDateString("en-US", { weekday: "long" });
      const items = trainItemsFor(wd, customSplit);
      exp += items.length;
      const day = (doneLog || {})[localKey(d)] || {};
      got += items.filter((it) => day[it]).length;
    }
    if (!counted) return null;
    return exp ? Math.round((got / exp) * 100) : 0;
  };
  const [openDay, setOpenDay] = useState(null);
  const [splitPdfLight, setSplitPdfLight] = useState(true);
  const [splitPdfPrev, setSplitPdfPrev] = useState(null);
  const [vTitle, setVTitle] = useState("");
  const [vUrl, setVUrl] = useState("");
  const [showBuilder, setShowBuilder] = useState(false);
  const [bDays, setBDays] = useState("6");
  const [bMins, setBMins] = useState("60");
  const [bFocus, setBFocus] = useState("Build muscle");
  const [building, setBuilding] = useState(false);

  const ytId = (url) => {
    const m = url.match(/(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/);
    return m ? m[1] : null;
  };

  const buildSplit = async () => {
    setBuilding(true);
    try {
      const txt = await askClaude([
        {
          role: "user",
          content: `Create a weekly training split. Constraints: ${bDays} days per week, about ${bMins} minutes per session, main focus: ${bFocus}. Client goal: ${goalText(profile)}. Respond ONLY with valid JSON, no markdown fences, in this shape: {"days":[{"day":"Monday","focus":"...","notes":"one short sentence"}], "summary":"2 sentence plain-language explanation of why this split fits"}. Include all 7 days of the week, marking non-training days as "Rest".`,
        },
      ], 1200);
      const clean = txt.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(clean);
      setCustomSplit(parsed);
    } catch {
      /* built-in engine takes over when external AI is unavailable */
      setCustomSplit(localSplit(bDays, bMins, bFocus, profile.goal));
    }
    setBuilding(false);
  };

  const rawSplit = customSplit
    ? customSplit.days.map((d) => ({ day: d.day, focus: d.focus, tag: d.hyrox ? (d.tag || "HYROX / CROSSFIT") : d.notes, hyrox: !!d.hyrox, exercises: d.exercises || [], warmup: customSplit.warmup, abs: customSplit.abs }))
    : SPLIT;
  const activeSplit = applySplitEdits(rawSplit, !!customSplit);
  const bucketName = customSplit ? "custom" : "coach";
  const saveDayEdit = (dayName, focus, exercises) => {
    const orig = rawSplit.find((x) => x.day === dayName);
    if (!orig) return;
    const cur = splitEdits;
    const bucket = { ...(cur[bucketName] || {}) };
    bucket[dayName] = { base: daySig(orig), focus, exercises };
    setSplitEdits({ ...cur, [bucketName]: bucket });
    setEditDay(null);
  };
  const dayOrder = activeSplit.map((x) => x.src);
  const [swapFrom, setSwapFrom] = useState(null);
  const swapDays = (a, b) => {
    const order = swapItems(dayOrder, a, b);
    const cur = splitEdits;
    const bucket = { ...(cur[bucketName] || {}) };
    if (order.every((n, i) => n === rawSplit[i].day)) delete bucket.__order; else bucket.__order = order;
    setSplitEdits({ ...cur, [bucketName]: bucket });
    setOpenDay(null);
    setEditDay(null);
  };
  const resetOrder = () => {
    const cur = splitEdits;
    const bucket = { ...(cur[bucketName] || {}) };
    delete bucket.__order;
    setSplitEdits({ ...cur, [bucketName]: bucket });
  };
  const anyMoved = activeSplit.some((x) => x.moved);
  const restoreDay = (dayName) => {
    const cur = splitEdits;
    const bucket = { ...(cur[bucketName] || {}) };
    delete bucket[dayName];
    setSplitEdits({ ...cur, [bucketName]: bucket });
    setEditDay(null);
  };

  const PlatformLogo = getPlatform(profile.aiPlatform).Logo;

  const qlWeekday = new Date(logDk + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" });
  const qlItems = trainItemsFor(qlWeekday, customSplit).map((id) => ({ id, label: itemLabel(id, qlWeekday) }));
  return (
    <div className="space-y-5">
      <TriBanner label="Training accountability" day={trainPctOver(1)} week={trainPctOver(7)} month={trainPctOver(30)}
        caption="Workouts checked off vs your split. 80% or higher glows green." />
      <QuickLog kind="train" dk={logDk} value={noteGet("quick", "train") || ""} onSave={(v) => noteSet("quick", "train", v)}
        items={qlItems} isChecked={isDone} phone={coachPhone}
        onApply={(m) => { const ch = {}; Object.entries(m).forEach(([id, st]) => { ch[id] = st === "done"; }); setDoneMany && setDoneMany(ch, logDk); }} />
      <LogDayPicker value={logDk} what="exercise" onChange={(o) => {
        setLogDk(o.k);
        setEditDay(null);
        setOpenDay(o.d.toLocaleDateString("en-US", { weekday: "long" }));
      }} />
      <Card style={{ position: "relative", overflow: "hidden" }}>
        <div className="flex items-center justify-between" style={{ position: "relative" }}>
          <Eyebrow>{customSplit ? "Your custom split" : "Weekly split"}</Eyebrow>
          <button onClick={() => setShowBuilder(!showBuilder)}
            style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.15em", background: "none", border: "none", cursor: "pointer" }}
            className="uppercase">
            {showBuilder ? "Close builder" : "Customize split"}
          </button>
        </div>

        <p style={{ ...fontBody, color: MUTED, fontSize: 12, lineHeight: 1.55, marginTop: 8, borderLeft: `2px solid ${RED}`, paddingLeft: 10 }}>
          If you'd like to replace a workout with a similar one that hits the same muscle — go ahead. These are guidelines to look, feel, and perform better. Intensity and consistency are what matter most.
        </p>

        {showBuilder && (
          <div className="mt-4 space-y-3" style={{ background: SURFACE2, borderRadius: 12, padding: 14, border: `1px solid ${LINE}` }}>
            <VoiceSplitBuilder currentDays={activeSplit} aiPlatform={profile.aiPlatform} onApply={(days) => {
              const cur = splitEdits;
              setSplitEdits({ ...cur, custom: {} });
              setCustomSplit({ summary: "Built from your voice directions — tweak any day with Edit workout.", days });
              setShowBuilder(false);
              setEditDay(null);
              setOpenDay(null);
            }} />
            <div style={{ ...fontDisplay, color: MUTED, fontSize: 10, letterSpacing: "0.16em", textAlign: "center" }} className="uppercase">— or build one from settings —</div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Days per week">
                <select style={inputStyle} value={bDays} onChange={(e) => setBDays(e.target.value)}>
                  {["3", "4", "5", "6"].map((d) => <option key={d}>{d}</option>)}
                </select>
              </Field>
              <Field label="Minutes per session">
                <select style={inputStyle} value={bMins} onChange={(e) => setBMins(e.target.value)}>
                  {["30", "45", "60", "75", "90"].map((d) => <option key={d}>{d}</option>)}
                </select>
              </Field>
            </div>
            <Field label="Main focus">
              <select style={inputStyle} value={bFocus} onChange={(e) => setBFocus(e.target.value)}>
                <option>Build muscle</option>
                <option>Lose fat</option>
                <option>Strength</option>
                <option>Hyrox/CrossFit / endurance</option>
                <option>Athletic performance</option>
              </select>
            </Field>
            <div className="flex gap-3 flex-wrap">
              <Btn onClick={() => window.open(aiLink(profile.aiPlatform, `Act as my PDray Performance coach and build me a complete weekly training split.\nRequirements: ${bDays} training days per week, about ${bMins} minutes per session, main focus: ${bFocus}, goals: ${goalText(profile)}.\nFor every training day list the exercises in order with sets x reps, which pairs to superset (the first exercise of each session is always solo, no superset), rest times, and a one-line form cue per exercise. Include warm-up cardio before every session (1 mile easy run or 15 min stair stepper) and abs at the end of every session except leg days. Then explain in 2-3 sentences why this split fits me.\nAfter all of that, output the split one more time as a single JSON code block in exactly this shape, covering all 7 days with rest days as focus "Rest": {"summary":"why this split fits","days":[{"day":"Monday","focus":"...","notes":"one short line"}]}.\nFinish your answer by telling me to copy that JSON block, open my app at https://pdrayday.github.io/pd-performance/ on the Train tab, tap "Refresh from AI", paste it, and hit "Apply to app".`), "_blank")}>
                <PlatformLogo s={14} /> Build my split with AI
              </Btn>
              <Btn variant="ghost" onClick={buildSplit} disabled={building}>
                {building ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {building ? "Building…" : customSplit ? "Rebuild in app" : "Quick-build in app"}
              </Btn>
              {customSplit && <Btn variant="ghost" onClick={() => setCustomSplit(null)}>Reset to coach's split</Btn>}
            </div>
            {customSplit?.summary && <p style={{ ...fontBody, color: MUTED, fontSize: 12, lineHeight: 1.5 }}>{customSplit.summary}</p>}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 mt-4" style={{ ...fontBody, color: MUTED, fontSize: 11 }}>
          {swapFrom != null ? (
            <span className="flex items-center gap-2" style={{ color: RED, fontWeight: 700, fontSize: 12 }}>
              Tap the day to switch {activeSplit[swapFrom]?.day.slice(0, 3)} with
              <button onClick={() => setSwapFrom(null)} style={{ ...fontBody, color: MUTED, fontSize: 11, fontWeight: 600, background: "none", border: `1px solid ${LINE}`, borderRadius: 99, padding: "2px 9px", cursor: "pointer" }}>Cancel</button>
            </span>
          ) : (
            <span className="flex items-center gap-1">Tap <ArrowUpDown size={12} /> then another day to switch them — or drag <Grip hint size={12} /></span>
          )}
          {anyMoved && (
            <button onClick={resetOrder} className="flex items-center gap-1" style={{ ...fontBody, color: RED, fontSize: 11, background: "none", border: "none", cursor: "pointer", padding: 0, flexShrink: 0 }}>
              <RotateCcw size={11} /> Reset week order
            </button>
          )}
        </div>
        <div className="mt-2 pd-classic">
          <DragList items={activeSplit} mode="swap" handle keyOf={(d) => d.day} onMove={swapDays} render={(d) => {
            const open = openDay === d.day;
            const idx = activeSplit.findIndex((x) => x.day === d.day);
            const picking = swapFrom != null;
            const isFrom = swapFrom === idx;
            const dayVideos = videos.filter((v) => v.day === d.src);
            return (
              <div style={{ border: `${isFrom ? 2 : 1}px ${picking && !isFrom ? "dashed" : "solid"} ${open || isFrom || picking ? RED : LINE}`, borderRadius: 12, overflow: "hidden", background: SURFACE }}>
                <div data-drag-handle onClick={() => { if (picking) { if (!isFrom) swapDays(swapFrom, idx); setSwapFrom(null); return; } setOpenDay(open ? null : d.day); }} className="flex items-center justify-between"
                  style={{ padding: "12px 14px 12px 8px", cursor: "pointer", background: open ? SURFACE2 : "transparent" }}>
                  <div className="flex items-center gap-2">
                    <Grip size={14} />
                    <span style={{ ...fontMono, color: MUTED, fontSize: 11, width: 32 }}>{d.day.slice(0, 3).toUpperCase()}</span>
                    <span style={{ ...fontDisplay, color: PAPER, fontSize: 15, letterSpacing: "0.04em" }} className="uppercase">{d.focus}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button data-no-drag onClick={(e) => { e.stopPropagation(); setSwapFrom(isFrom ? null : idx); setOpenDay(null); }}
                      aria-label={`Switch ${d.day} with another day`} title="Switch with another day"
                      style={{ width: 30, height: 30, borderRadius: 99, border: `1px solid ${isFrom ? RED : LINE}`, background: isFrom ? SATIN : "transparent", display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                      <ArrowUpDown size={14} color={isFrom ? "var(--on-satin)" : RED} />
                    </button>
                    {d.edited && (
                      <span style={{ ...fontDisplay, color: MUTED, fontSize: 9.5, letterSpacing: "0.15em", border: `1px solid ${LINE}`, borderRadius: 99, padding: "1px 7px" }} className="uppercase">Edited</span>
                    )}
                    {d.hyrox && (
                      <span style={{ ...fontDisplay, color: RED, fontSize: 10, letterSpacing: "0.15em" }} className="uppercase">{d.tag}</span>
                    )}
                    <ChevronRight size={16} color={RED} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
                  </div>
                </div>

                {open && (
                  <div style={{ padding: "0 14px 14px", background: SURFACE2 }}>
                    {(() => {
                      const wd = (x) => x.toLocaleDateString("en-US", { weekday: "long" });
                      const opts = logChoices();
                      const sel = opts.find((o) => o.k === logDk) || opts[0];
                      if (wd(sel.d) === d.day || editDay === d.day) return null;
                      const target = opts.find((o) => o.i <= 6 && wd(o.d) === d.day);
                      return (
                        <div className="flex items-center justify-between gap-2 mt-2" style={{ background: SURFACE, border: `1px dashed ${LINE}`, borderRadius: 10, padding: "8px 10px" }}>
                          <span style={{ ...fontBody, color: MUTED, fontSize: 11.5, lineHeight: 1.45 }}>
                            Checks here count for {sel.i === 0 ? "today" : sel.d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, not a {d.day}.
                          </span>
                          {target && (
                            <button onClick={() => setLogDk(target.k)} className="uppercase"
                              style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.1em", color: "#fff", background: SATIN, border: "none", borderRadius: 99, padding: "6px 10px", cursor: "pointer", flexShrink: 0 }}>
                              Log {target.i === 0 ? "today" : target.d.toLocaleDateString("en-US", { weekday: "short", month: "numeric", day: "numeric" })}
                            </button>
                          )}
                        </div>
                      );
                    })()}
                    {editDay !== d.day && (
                      <div className="flex justify-end" style={{ paddingTop: 2 }}>
                        <button onClick={() => setEditDay(d.day)} className="flex items-center gap-1 uppercase"
                          style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", color: RED, background: "transparent", border: `1px solid ${LINE}`, borderRadius: 99, padding: "5px 10px", cursor: "pointer" }}>
                          <Pencil size={12} color={RED} /> Edit workout
                        </button>
                      </div>
                    )}
                    {editDay === d.day ? (
                      <>
                        {d.hyrox && <HyroxCircuit dayLabel={d.day} snaps={snaps} addSnap={addSnap} isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} />}
                        <WorkoutEditor day={d} onCancel={() => setEditDay(null)}
                          onSave={(focus, exercises) => saveDayEdit(d.src, focus, exercises)}
                          onRestore={d.edited ? () => restoreDay(d.src) : null} />
                      </>
                    ) : d.hyrox ? (
                      <>
                        <HyroxCircuit dayLabel={d.day} snaps={snaps} addSnap={addSnap} isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} />
                        {d.exercises && d.exercises.length > 0 && <ExerciseList exercises={d.exercises} onReorder={(ex) => saveDayEdit(d.src, d.focus, ex)} snaps={snaps} addSnap={addSnap} dayLabel={d.day} isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} />}
                      </>
                    ) : d.exercises && d.exercises.length > 0 ? (
                      <ExerciseList exercises={d.exercises} onReorder={(ex) => saveDayEdit(d.src, d.focus, ex)} snaps={snaps} addSnap={addSnap} dayLabel={d.day} isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} />
                    ) : (
                      <p style={{ ...fontBody, color: MUTED, fontSize: 13, lineHeight: 1.5, marginTop: 6 }}>
                        {customSplit ? d.tag : d.day === "Sunday" ? "Full rest. Walk, stretch, sleep, hydrate — recovery is where the growth happens." : `${d.focus} session.`}
                      </p>
                    )}

                    {dayVideos.length > 0 && (
                      <div className="mt-3 space-y-3">
                        <Eyebrow>Coach's videos</Eyebrow>
                        {dayVideos.map((v) => {
                          const id = ytId(v.url);
                          return (
                            <div key={v.id} style={{ borderRadius: 10, overflow: "hidden", border: `1px solid ${LINE}` }}>
                              {id ? (
                                <iframe title={v.title} src={`https://www.youtube.com/embed/${id}`}
                                  style={{ width: "100%", aspectRatio: "16/9", border: "none", display: "block" }} allowFullScreen />
                              ) : (
                                <a href={v.url} target="_blank" rel="noreferrer" className="flex items-center gap-2"
                                  style={{ ...fontBody, color: PAPER, fontSize: 13, padding: 12, textDecoration: "none" }}>
                                  <Play size={14} color={RED} /> {v.title || v.url}
                                </a>
                              )}
                              <div className="flex items-center justify-between" style={{ padding: "8px 12px" }}>
                                <span style={{ ...fontBody, color: MUTED, fontSize: 12 }}>{v.title}</span>
                                {trainerMode && (
                                  <button onClick={() => removeVideo(v.id)} style={{ background: "none", border: "none", cursor: "pointer" }}>
                                    <Trash2 size={14} color={MUTED} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <NoteBox label={logDk === acctKey(new Date()) ? "What I actually did today" : `What I actually did · ${fmtShort(logDk)}`} placeholder="e.g. swapped squats for leg press 4×10, added 10 min incline walk — exactly what you did goes to your coach"
                      value={noteGet("train", d.day)} onSave={(t) => noteSet("train", d.day, t)} />
                    <div className="mt-3 flex items-center gap-2 flex-wrap" style={{ borderTop: `1px dashed ${LINE}`, paddingTop: 10 }}>
                      <PhotoPick label="Snap this workout" onPick={(p) => addSnap("workout", p, `${d.day} — ${d.focus}`)} />
                      {(snaps || []).filter((x) => x.type === "workout" && x.label === `${d.day} — ${d.focus}`).slice(0, 5).map((x) => (
                        <div key={x.id} style={{ textAlign: "center" }}>
                          <img src={x.photo} alt="workout snap" style={{ width: 40, height: 40, objectFit: "cover", borderRadius: 8, border: `1px solid ${LINE}` }} />
                          <div style={{ ...fontBody, color: MUTED, fontSize: 8, marginTop: 1 }}>{x.date.slice(5)}</div>
                        </div>
                      ))}
                    </div>

                    {trainerMode && (
                      <div className="mt-3 space-y-2" style={{ borderTop: `1px dashed ${LINE}`, paddingTop: 12 }}>
                        <div className="flex items-center gap-2">
                          <Video size={14} color={RED} />
                          <span style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.15em" }} className="uppercase">Trainer: add video</span>
                        </div>
                        <input style={inputStyle} placeholder="Video title (e.g. Sled push form)" value={vTitle} onChange={(e) => setVTitle(e.target.value)} />
                        <input style={inputStyle} placeholder="Video URL (YouTube or any link)" value={vUrl} onChange={(e) => setVUrl(e.target.value)} />
                        <Btn variant="ghost" onClick={() => {
                          if (!vUrl.trim()) return;
                          addVideo({ id: Date.now().toString(), day: d.src, title: vTitle.trim() || "Demo", url: vUrl.trim() });
                          setVTitle(""); setVUrl("");
                        }}>
                          <Plus size={14} /> Add to {d.day}
                        </Btn>
                      </div>
                    )}
                    {!trainerMode && dayVideos.length === 0 && d.src !== "Sunday" && (
                      <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 10 }}>
                        No videos yet — your trainer will post demos here.
                      </p>
                    )}
                  </div>
                )}
              </div>
            );
          }} />
        </div>

        <AiApplyBox
          hint={`Tapped "Build my split with AI"? When the AI finishes, copy the JSON code block at the end of its answer, come back here, paste it below, and apply — your Train tab refreshes with the new split.`}
          onApply={(raw) => {
            try {
              const m = raw.replace(/```json|```/g, "").match(/\{[\s\S]*\}/);
              if (!m) return { ok: false, text: "No JSON found — copy the AI's whole JSON code block." };
              const parsed = JSON.parse(m[0]);
              if (!Array.isArray(parsed.days) || !parsed.days.length) return { ok: false, text: 'That JSON has no "days" list — copy the full block.' };
              setCustomSplit(parsed);
              setOpenDay(null);
              return { ok: true, text: "Split loaded — your Train tab is refreshed." };
            } catch { return { ok: false, text: "Couldn't read that — paste the complete JSON block." }; }
          }} />

        <div className="mt-4 flex items-center gap-2 flex-wrap" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
          <Btn onClick={() => downloadSplitPdf(activeSplit, !!customSplit, splitPdfLight, false)}>
            <Download size={14} /> Download PDF
          </Btn>
          <Btn onClick={() => downloadSplitPdf(activeSplit, !!customSplit, splitPdfLight, "image")}>
            <ImageDown size={14} /> Save to Photos
          </Btn>
          <Btn variant="ghost" onClick={() => setSplitPdfPrev(downloadSplitPdf(activeSplit, !!customSplit, splitPdfLight, true))}>
            Preview
          </Btn>
          {splitPdfPrev && <PdfPreviewOverlay url={splitPdfPrev} title="Workout PDF" onClose={() => setSplitPdfPrev(null)} />}
          <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
            {["White", "Dark"].map((m) => {
              const on = (m === "White") === splitPdfLight;
              return (
                <button key={m} onClick={() => setSplitPdfLight(m === "White")} className="uppercase"
                  style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.1em", padding: "7px 12px", border: "none", cursor: "pointer", background: on ? SATIN : "transparent", color: on ? "#fff" : MUTED }}>
                  {m}
                </button>
              );
            })}
          </div>
          <span style={{ ...fontBody, color: MUTED, fontSize: 10.5 }}>White = printer-friendly</span>
        </div>
      </Card>

      {/* cardio & abs — editable, removable */}
      <CardioAbsCard snaps={snaps} addSnap={addSnap} isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} />

      {trainerMode && <TrainerResources />}

    </div>
  );
}

/* ---------- cardio & abs card: check off, edit, add, remove, or drop the whole section ---------- */
function CardioAbsCard({ snaps, addSnap, isDone, toggleDone, noteGet, noteSet }) {
  const ca = useCardioAbs();
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [draft, setDraft] = useState([]);
  const small = { ...inputStyle, padding: "7px 9px", fontSize: 12.5 };
  if (ca.hidden) return (
    <Card style={{ padding: 14 }}>
      <div className="flex items-center justify-between gap-3">
        <span style={{ ...fontBody, color: MUTED, fontSize: 12.5, lineHeight: 1.5 }}>Cardio & Abs is off — it no longer counts toward your training accountability.</span>
        <Btn variant="ghost" onClick={() => setCardioAbs({ ...ca, hidden: false, items: ca.items && ca.items.length ? ca.items : CA_DEFAULT.items })}><Plus size={14} /> Add back</Btn>
      </div>
    </Card>
  );
  const beginEdit = () => { setDraft((ca.items || []).map((x) => ({ ...x }))); setEditing(true); setConfirmRemove(false); };
  const upd = (i, patch) => setDraft(draft.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = () => {
    const kept = draft.filter((x) => (x.title || "").trim()).map((x) => ({ ...x, title: x.title.trim(), desc: (x.desc || "").trim() }));
    setCardioAbs({ ...ca, items: kept });
    setEditing(false);
  };
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <Eyebrow>Cardio & Abs</Eyebrow>
        {!editing && (
          <div className="flex items-center gap-2">
            <button onClick={beginEdit} className="flex items-center gap-1 uppercase"
              style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", color: RED, background: "transparent", border: `1px solid ${LINE}`, borderRadius: 99, padding: "5px 10px", cursor: "pointer" }}>
              <Pencil size={12} color={RED} /> Edit
            </button>
            <IconBtn label="Remove the Cardio & Abs section" onClick={() => setConfirmRemove(true)}><Trash2 size={13} color={MUTED} /></IconBtn>
          </div>
        )}
      </div>
      {confirmRemove && (
        <div className="mt-3" style={{ border: `1px solid ${RED}`, borderRadius: 12, padding: 12 }}>
          <p style={{ ...fontBody, color: PAPER, fontSize: 12.5, margin: 0, lineHeight: 1.5 }}>Remove the whole Cardio & Abs section? It'll stop counting toward your accountability. You can add it back anytime.</p>
          <div className="flex gap-2 mt-3">
            <Btn onClick={() => { setCardioAbs({ ...ca, hidden: true }); setConfirmRemove(false); }}><Trash2 size={14} /> Remove</Btn>
            <Btn variant="ghost" onClick={() => setConfirmRemove(false)}>Keep it</Btn>
          </div>
        </div>
      )}
      {editing ? (
        <div className="mt-3 space-y-2">
          {draft.map((x, i) => (
            <div key={x.id} style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "9px 10px" }}>
              <div className="flex items-center gap-2">
                <input style={{ ...small, fontWeight: 600 }} value={x.title} placeholder="e.g. Stretch & mobility" onChange={(e) => upd(i, { title: e.target.value })} />
                <IconBtn label="Remove item" onClick={() => setDraft(draft.filter((_, j) => j !== i))}><Trash2 size={13} color={MUTED} /></IconBtn>
              </div>
              <textarea rows={2} style={{ ...small, marginTop: 6, resize: "vertical" }} value={x.desc} placeholder="What to do" onChange={(e) => upd(i, { desc: e.target.value })} />
              <label className="flex items-center gap-2 mt-2" style={{ ...fontBody, color: MUTED, fontSize: 12, cursor: "pointer" }}>
                <input type="checkbox" checked={!!x.skipLeg} onChange={(e) => upd(i, { skipLeg: e.target.checked })} /> Skip on leg days
              </label>
            </div>
          ))}
          {draft.length === 0 && <p style={{ ...fontBody, color: MUTED, fontSize: 12.5 }}>No items — add one, or save to keep the section empty.</p>}
          <div className="flex gap-2 flex-wrap pt-1">
            <Btn variant="ghost" onClick={() => setDraft([...draft, { id: `Extra · ${Date.now()}`, title: "", desc: "", skipLeg: false, at: "end" }])}><Plus size={14} /> Add item</Btn>
            <Btn variant="ghost" onClick={() => setDraft(CA_DEFAULT.items.map((x) => ({ ...x })))}><RotateCcw size={13} /> Defaults</Btn>
          </div>
          <div className="flex gap-2 pt-1">
            <Btn onClick={save} style={{ flex: 1, justifyContent: "center" }}><Check size={14} /> Save</Btn>
            <Btn variant="ghost" onClick={() => setEditing(false)}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <div className="mt-3 space-y-2 pd-classic">
          {(ca.items || []).length === 0 && <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, margin: 0 }}>Nothing here yet — tap Edit to add cardio, abs, mobility, or anything you do every session.</p>}
          {(ca.items || []).map((x) => (
            <div key={x.id} style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px" }}>
              <div className="flex items-center justify-between gap-2">
                <div style={{ minWidth: 0 }}>
                  <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{x.title}</div>
                  {x.desc && <div style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 2 }}>{x.desc}</div>}
                </div>
                <div className="flex items-center gap-1" style={{ flexShrink: 0 }}>
                  {(snaps || []).filter((sn) => sn.type === "workout" && sn.label === x.id).slice(0, 3).map((sn) => <SnapThumb key={sn.id} x={sn} size={22} />)}
                  <TinySnap onSave={(data, vid) => addSnap("workout", data, x.id, vid)} />
                  <DoneBox id={x.id} isDone={isDone} toggleDone={toggleDone} />
                </div>
              </div>
              <RowNote value={noteGet("train", x.id)} onSave={(t) => noteSet("train", x.id, t)} />
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function SnapCard({ title, type, snaps, addSnap }) {
  const mine = (snaps || []).filter((x) => x.type === type).slice(0, 6);
  return (
    <Card>
      <div className="flex items-center justify-between">
        <Eyebrow>{title}</Eyebrow>
        <PhotoPick label="Add photo" icon={ImagePlus} onPick={(p) => addSnap(type, p)} />
      </div>
      {mine.length > 0 ? (
        <div className="flex gap-2 mt-3 flex-wrap">
          {mine.map((x) => (
            <div key={x.id} style={{ textAlign: "center" }}>
              <img src={x.photo} alt={type} style={{ width: 56, height: 56, objectFit: "cover", borderRadius: 10, border: `1px solid ${LINE}` }} />
              <div style={{ ...fontBody, color: MUTED, fontSize: 9, marginTop: 2 }}>{x.date.slice(5)}</div>
            </div>
          ))}
        </div>
      ) : (
        <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8 }}>Snap it — your coach looks for consistency, not perfection.</p>
      )}
    </Card>
  );
}

/* ====================================================================== */
/* TAB 3 — DIET                                                           */
/* ====================================================================== */
function DietTab({ profile, dietPrefs, setDietPrefs, dietPlan, setDietPlan, snaps, addSnap, isDone: isDoneAt, toggleDone: toggleDoneAt, noteGet: noteGetAt, noteSet: noteSetAt, doneLog, trainerMode, coachPhone }) {
  const [logDk, setLogDk] = useState(() => acctKey(new Date()));
  const [editPlan, setEditPlan] = useState(false);
  const isDone = (id) => isDoneAt(id, logDk);
  const toggleDone = (id) => toggleDoneAt(id, logDk);
  const noteGet = (kind, key) => noteGetAt(kind, key, logDk);
  const noteSet = (kind, key, val) => noteSetAt(kind, key, val, logDk);
  const mealKeysList = (() => {
    const keys = [];
    (dietPlan || "").split("\n").forEach((ln) => {
      const t = ln.trim();
      if (/^meal \d/i.test(t)) {
        const ci = t.indexOf(":");
        const k = (ci > 0 ? t.slice(0, ci) : t).replace(/\s*\(.*\)/, "");
        if (!keys.includes(k)) keys.push(k);
      }
    });
    return keys;
  })();
  useAcctWindow();
  const mealPctOver = (n) => {
    if (!mealKeysList.length) return null;
    let exp = 0, got = 0;
    for (let i = 0; i < n; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      if (!dayCounts(d)) continue;
      exp += mealKeysList.length;
      const day = (doneLog || {})[localKey(d)] || {};
      got += mealKeysList.filter((k) => day[`meal:${k}`]).length;
    }
    return exp ? Math.round((got / exp) * 100) : null;
  };
  const [prefs, setPrefs] = useState(dietPrefs);
  const [loading, setLoading] = useState(false);
  const [allergyInput, setAllergyInput] = useState("");

  useEffect(() => { setPrefs(dietPrefs); }, [dietPrefs]);

  const update = (patch) => {
    const n = { ...prefs, ...patch };
    setPrefs(n);
    setDietPrefs(n);
  };

  const addAllergy = () => {
    const a = allergyInput.trim();
    if (!a) return;
    update({ allergies: [...(prefs.allergies || []), a] });
    setAllergyInput("");
  };

  const fasting = prefs.mealsPerDay === "0";
  const [showPrefs, setShowPrefs] = useState(!dietPlan);
  const [dietPdfLight, setDietPdfLight] = useState(true);
  const [dietPdfPrev, setDietPdfPrev] = useState(null);
  const PlatformLogo = getPlatform(profile.aiPlatform).Logo;

  const generate = async () => {
    setLoading(true);
    try {
      const mealLine = fasting
        ? "Meals per day: 0 — the client is doing a fasting protocol. Build the plan around fasting windows, hydration, electrolytes, and how to structure eating on refeed/non-fasting days."
        : `Meals per day: ${prefs.mealsPerDay}.`;
      const txt = await askClaude([
        {
          role: "user",
          content: `You are a nutrition coach. Build a simple weekly diet plan in plain language.
Client: goals ${goalText(profile)}, weight ${profile.weightLb || "?"} lb, trains 6 days/week (push/pull split, optional Hyrox/CrossFit-style conditioning day).
Diet goal: ${prefs.dietGoal}. ${mealLine}
Foods they like: ${prefs.likes || "no preference"}.
Foods to avoid (dislikes): ${prefs.dislikes || "none"}.
Allergies — NEVER include these: ${(prefs.allergies || []).join(", ") || "none"}.
Weekly structure notes: ${prefs.schedule || "standard week"}.
Format: start with a 2-sentence overview including a daily calorie and protein target. Then "TRAINING DAYS" and "REST DAY" sections${fasting ? "" : `, each listing the ${prefs.mealsPerDay} meals with 2 simple food options per meal`}. Plain language, no markdown symbols like # or *, under 350 words.`,
        },
      ], 1500);
      setDietPlan(txt);
    } catch {
      /* built-in engine takes over when external AI is unavailable */
      setDietPlan(localDiet(profile, prefs));
    }
    setLoading(false);
  };

  const qlTarget = (() => {
    const t = (dietPlan || "").slice(0, 600);
    const cal = t.match(/(\d{1,2},?\d{3})\s*(?:k?cal|calories)/i);
    const pro = t.match(/(\d{2,3})\s*g(?:rams)?\s*(?:of\s*)?protein/i);
    return cal ? { cal: parseInt(cal[1].replace(",", ""), 10), p: pro ? parseInt(pro[1], 10) : null } : null;
  })();
  const qlPlanLine = mealKeysList.length ? `Meals on plan checked off: ${mealKeysList.filter((k) => isDone(`meal:${k}`)).length}/${mealKeysList.length}` : "";
  return (
    <>
    {mealKeysList.length > 0 && (
      <div style={{ marginBottom: 20 }}>
        <TriBanner label="Nutrition accountability" day={mealPctOver(1)} week={mealPctOver(7)} month={mealPctOver(30)}
          caption="Meals checked off vs your plan. 80% or higher glows green." />
      </div>
    )}
    <div style={{ marginBottom: 20 }}>
      <QuickLog kind="fuel" dk={logDk} value={noteGet("quick", "fuel") || ""} onSave={(v) => noteSet("quick", "fuel", v)}
        target={qlTarget} planLine={qlPlanLine} phone={coachPhone} />
    </div>
    {mealKeysList.length > 0 && (
      <div style={{ marginBottom: 20 }}>
        <LogDayPicker value={logDk} what="meal" onChange={(o) => setLogDk(o.k)} />
      </div>
    )}
    <div className="fuel-cols">
      <div className="space-y-5">
      <Card>
        <button onClick={() => setShowPrefs(!showPrefs)} className="flex items-center justify-between w-full"
          style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
          <Eyebrow>Fuel preferences</Eyebrow>
          <ChevronRight size={16} color={RED} style={{ transform: showPrefs ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
        </button>
        {!showPrefs && (
          <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 6, marginBottom: 0 }}>
            {prefs.dietGoal} · {fasting ? "fasting protocol" : `${prefs.mealsPerDay} meals/day`} — tap to edit or rebuild your plan.
          </p>
        )}
        {showPrefs && (<>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <Field label="Diet goal">
            <select style={inputStyle} value={prefs.dietGoal} onChange={(e) => update({ dietGoal: e.target.value })}>
              <option>Fat loss (cut)</option>
              <option>Maintain</option>
              <option>Muscle gain (bulk)</option>
              <option>Recomposition</option>
            </select>
          </Field>
          <Field label="Meals per day">
            <select style={inputStyle} value={prefs.mealsPerDay} onChange={(e) => update({ mealsPerDay: e.target.value })}>
              {["0", "1", "2", "3", "4", "5", "6"].map((m) => <option key={m}>{m}</option>)}
            </select>
          </Field>
        </div>
        {fasting && (
          <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8, lineHeight: 1.5, borderLeft: `2px solid ${RED}`, paddingLeft: 10 }}>
            0 meals = fasting protocol. The plan will cover fasting windows, electrolytes, and how to structure your refeed days.
          </p>
        )}
        <div className="mt-3 space-y-3">
          <Field label="Foods you like">
            <input style={inputStyle} placeholder="e.g. chicken, rice, steak, greek yogurt" value={prefs.likes} onChange={(e) => update({ likes: e.target.value })} />
          </Field>
          <Field label="Foods you don't like (we'll filter these out)">
            <input style={inputStyle} placeholder="e.g. fish, mushrooms, cottage cheese" value={prefs.dislikes} onChange={(e) => update({ dislikes: e.target.value })} />
          </Field>
          <Field label="Allergies (strictly excluded)">
            <div className="flex gap-2">
              <input style={inputStyle} placeholder="e.g. peanuts" value={allergyInput} onChange={(e) => setAllergyInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addAllergy()} />
              <Btn variant="ghost" onClick={addAllergy}><Plus size={14} /></Btn>
            </div>
            {(prefs.allergies || []).length > 0 && (
              <div className="flex flex-wrap gap-2 mt-2">
                {prefs.allergies.map((a, i) => (
                  <span key={i} className="flex items-center gap-1" style={{ ...fontBody, fontSize: 12, color: PAPER, background: SURFACE2, border: `1px solid ${RED}`, borderRadius: 99, padding: "4px 10px" }}>
                    {a}
                    <X size={12} style={{ cursor: "pointer" }} onClick={() => update({ allergies: prefs.allergies.filter((_, j) => j !== i) })} />
                  </span>
                ))}
              </div>
            )}
          </Field>
          <Field label="Weekly schedule notes (optional)">
            <input style={inputStyle} placeholder="e.g. busy weekday lunches, family dinner Sundays" value={prefs.schedule} onChange={(e) => update({ schedule: e.target.value })} />
          </Field>
        </div>
        <div className="mt-4">
          <div className="flex gap-3 flex-wrap">
            <Btn onClick={() => window.open(aiLink(profile.aiPlatform, `Act as my PDray Performance nutrition coach and build me a complete weekly meal plan.\nClient: goal ${prefs.dietGoal}, ${prefs.mealsPerDay} meals per day${profile.weightLb ? `, current weight ${profile.weightLb} lb` : ""}, trains 6 days/week (push/pull split with Hyrox-style conditioning). Foods I like: ${prefs.likes || "no preference"}. Avoid: ${prefs.dislikes || "none"}. Allergies: ${(prefs.allergies || []).join(", ") || "none"}.${prefs.schedule ? ` Schedule notes: ${prefs.schedule}.` : ""}\nGive me daily calorie, protein, fat, and carb targets with a one-line explanation of how you got them, then a meal-by-meal plan with exact foods and portions and the macros in parentheses right next to every meal, a daily total at the bottom, a hydration target of about 120 oz of water, and my carb rule: extra carbs have to be earned with cardio — run first, then eat the carbs.\nAfter all of that, output the full plan one more time as one plain-text block formatted exactly like this: section headers in ALL CAPS (DAILY TARGETS, MEAL PLAN, HYDRATION, RULES), meal lines starting with "Meal 1 —", "Meal 2 —" and so on with macros in parentheses, and a DAILY TOTAL line.\nFinish your answer by telling me to copy that text block, open my app at https://pdrayday.github.io/pd-performance/ on the Fuel tab, tap "Refresh from AI", paste it, and hit "Apply to app".`), "_blank")}>
              <PlatformLogo s={14} /> Build my plan with AI
            </Btn>
            <Btn variant="ghost" onClick={generate} disabled={loading}>
              {loading ? <RefreshCw size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {loading ? "Building…" : dietPlan ? "Rebuild in app" : "Quick-build in app"}
            </Btn>
          </div>
          <AiApplyBox
            hint={`Tapped "Build my plan with AI"? When the AI finishes, copy the plain-text plan block at the end of its answer, come back here, paste it below, and apply — your Fuel tab refreshes with the new meal plan.`}
            onApply={(raw) => {
              const t = raw.replace(/```[a-z]*\n?/gi, "").replace(/```/g, "").trim();
              if (t.length < 60) return { ok: false, text: "That looks too short — paste the AI's full plan block." };
              setDietPlan(t);
              return { ok: true, text: "Meal plan loaded — your Fuel tab is refreshed." };
            }} />
        </div>
        </>)}
      </Card>

      </div>

      <div className="space-y-5">
      {dietPlan ? (
        <Card>
          <div className="flex items-center justify-between gap-2">
            <Eyebrow>Your weekly plan</Eyebrow>
            {!editPlan && (
              <button onClick={() => setEditPlan(true)} className="flex items-center gap-1 uppercase"
                style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", color: RED, background: "transparent", border: `1px solid ${LINE}`, borderRadius: 99, padding: "5px 10px", cursor: "pointer", flexShrink: 0 }}>
                <Pencil size={12} color={RED} /> Edit
              </button>
            )}
          </div>
          {editPlan ? (
            <MealPlanEditor plan={dietPlan} onCancel={() => setEditPlan(false)} onSave={(t) => { setDietPlan(t); setEditPlan(false); }} />
          ) : (<>
          <div className="mt-3">
            <div className="flex items-center gap-1" style={{ ...fontBody, color: MUTED, fontSize: 11, marginBottom: 6 }}>Drag <Grip hint size={12} /> to move a meal</div>
            <DragList items={dietPlan.split("\n").map((x) => x.trim()).filter(Boolean)} gap={0} keyOf={(t, i) => `${i}:${t}`}
              canDrag={(t) => isPlanMeal(t)}
              onMove={(a, b) => {
                const lines = moveItem(dietPlan.split("\n").map((x) => x.trim()).filter(Boolean), a, b);
                const rows = renumberMeals(lines.map((t) => ({ t })));
                const out = [];
                rows.forEach((r, i) => { if (i > 0 && isPlanHead(r.t)) out.push(""); out.push(r.t); });
                setDietPlan(out.join("\n"));
              }}
              render={(t, i) => {
              if (/^[A-Z][A-Z \/&'\u2019-]{3,}$/.test(t)) return (
                <div style={{ ...fontDisplay, color: RED, fontSize: 12, letterSpacing: "0.16em", marginTop: 16, marginBottom: 8 }} className="uppercase">{t}</div>
              );
              if (/^meal \d/i.test(t)) {
                const ci = t.indexOf(":");
                const mealKey = (ci > 0 ? t.slice(0, ci) : t).replace(/\s*\(.*\)/, "");
                const mealSnaps = (snaps || []).filter((x) => x.type === "meal" && x.label === mealKey).slice(0, 4);
                return (
                  <div style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px", marginBottom: 8 }}>
                    <span style={{ float: "right", marginLeft: 10, marginTop: 2 }}><Grip /></span>
                    <span style={{ ...fontBody, color: RED, fontSize: 12.5, fontWeight: 600 }}>{ci > 0 ? t.slice(0, ci + 1) : ""} </span>
                    <span style={{ ...fontBody, color: PAPER, fontSize: 12.5, lineHeight: 1.6 }}>{ci > 0 ? t.slice(ci + 1) : t}</span>
                    <div className="flex items-center gap-2 mt-2 flex-wrap">
                      <TinySnap onSave={(data, vid) => addSnap("meal", data, mealKey, vid)} />
                      <DoneBox id={`meal:${mealKey}`} isDone={isDone} toggleDone={toggleDone} />
                      {mealSnaps.map((x) => (
                        <div key={x.id} style={{ textAlign: "center" }}>
                          <SnapThumb x={x} size={36} />
                          <div style={{ ...fontBody, color: MUTED, fontSize: 8, marginTop: 1 }}>{x.date.slice(5)}</div>
                        </div>
                      ))}
                    </div>
                    <MealSwap note={noteGet("meals", mealKey)}
                      onSave={(v) => noteSet("meals", mealKey, v)}
                      onClear={() => noteSet("meals", mealKey, null)} />
                  </div>
                );
              }
              return <p style={{ ...fontBody, color: PAPER, fontSize: 13, lineHeight: 1.75, margin: "0 0 10px" }}>{t}</p>;
            }} />
          </div>
          <div className="mt-3 flex items-center gap-2 flex-wrap" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 12 }}>
            <Btn onClick={() => downloadDietPdf(dietPlan, prefs, profile, dietPdfLight, false)}>
              <Download size={14} /> Download PDF
            </Btn>
            <Btn onClick={() => downloadDietPdf(dietPlan, prefs, profile, dietPdfLight, "image")}>
              <ImageDown size={14} /> Save to Photos
            </Btn>
            <Btn variant="ghost" onClick={() => setDietPdfPrev(downloadDietPdf(dietPlan, prefs, profile, dietPdfLight, true))}>
              Preview
            </Btn>
            {dietPdfPrev && <PdfPreviewOverlay url={dietPdfPrev} title="Meal Plan PDF" onClose={() => setDietPdfPrev(null)} />}
            <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
              {["White", "Dark"].map((m) => {
                const on = (m === "White") === dietPdfLight;
                return (
                  <button key={m} onClick={() => setDietPdfLight(m === "White")} className="uppercase"
                    style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.1em", padding: "7px 12px", border: "none", cursor: "pointer", background: on ? SATIN : "transparent", color: on ? "#fff" : MUTED }}>
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
          <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 12, borderTop: `1px solid ${LINE}`, paddingTop: 10 }}>
            General guidance — always double-check labels for your allergens.
          </p>
          </>)}
        </Card>
      ) : (
        <Card>
          <Eyebrow>Your weekly plan</Eyebrow>
          <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 12, lineHeight: 1.6 }}>
            Your full meal plan lays out here — every meal, calories, and macros. Set your preferences on the left and hit “Build my plan.”
          </p>
        </Card>
      )}
      </div>
    </div>
    {dietPlan ? <div style={{ marginTop: 20 }}><GroceryCard dietPlan={dietPlan} /></div> : null}
    {trainerMode && <div style={{ marginTop: 20 }}><TrainerResources /></div>}
    </>
  );
}

/* ====================================================================== */
/* TAB 4 — ACCOUNTABILITY (with reminders)                                */
/* ====================================================================== */
const LEADS = ["15 min", "30 min", "1 hour", "1 day", "1 week"];
const fmt12 = (t) => { const [h, m] = (t || "18:00").split(":").map(Number); return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`; };
const LEAD_MS = { "15 min": 15 * 60e3, "30 min": 30 * 60e3, "1 hour": 60 * 60e3, "1 day": 24 * 3600e3, "1 week": 7 * 24 * 3600e3 };

function PhotoHistoryCard({ snaps, dailyLog, progress }) {
  const items = [
    ...(snaps || []).map((x) => ({ id: "s" + x.id, date: x.date, photo: x.photo, video: x.video, label: `${x.type === "meal" ? "Meal" : "Workout"}${x.label ? ` · ${x.label}` : ""}` })),
    ...Object.entries(dailyLog || {}).filter(([, v]) => v && v.photo).map(([d, v]) => ({ id: "d" + d, date: d, photo: v.photo, label: "Daily check-in" })),
    ...(progress || []).filter((p) => p.photo).map((p) => ({ id: "p" + p.id, date: p.date, photo: p.photo, label: `Weigh-in · ${p.weight} lb` })),
  ].sort((a, b) => (a.date < b.date ? 1 : -1));
  const groups = {};
  items.forEach((it) => { const m = it.date.slice(0, 7); (groups[m] = groups[m] || []).push(it); });
  const monthName = (m) => new Date(m + "-15T12:00:00").toLocaleDateString(undefined, { month: "long", year: "numeric" });
  return (
    <Card>
      <div className="flex items-center justify-between">
        <Eyebrow>Photo history</Eyebrow>
        <Camera size={14} color={RED} />
      </div>
      {items.length === 0 ? (
        <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, marginTop: 8, lineHeight: 1.6 }}>
          Every photo you upload — workout snaps, meal snaps, daily check-ins, weigh-ins — collects here so you can watch the change build over weeks and months.
        </p>
      ) : (
        Object.entries(groups).map(([m, arr]) => (
          <div key={m} className="mt-3">
            <div style={{ ...fontDisplay, color: MUTED, fontSize: 10, letterSpacing: "0.16em" }} className="uppercase">{monthName(m)} · {arr.length}</div>
            <div className="mt-2" style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6 }}>
              {arr.map((it) => (
                <div key={it.id}>
                  {it.video ? (
                    <video src={it.photo} muted playsInline controls style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8, border: `1px solid ${LINE}` }} />
                  ) : (
                    <img src={it.photo} alt={it.label} style={{ width: "100%", aspectRatio: "1", objectFit: "cover", borderRadius: 8, border: `1px solid ${LINE}` }} />
                  )}
                  <div style={{ ...fontBody, color: MUTED, fontSize: 8.5, marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{it.date.slice(5)} · {it.label}</div>
                </div>
              ))}
            </div>
          </div>
        ))
      )}
    </Card>
  );
}

const LOG_ITEMS = [["workout", "Workout"], ["breakfast", "Breakfast"], ["lunch", "Lunch"], ["dinner", "Dinner"], ["snack", "Snack"]];

function AccountabilityTab({ commitments, setCommitments, dailyLog, setDailyLog, profile, setProfile, progress, setProgress, snaps, noteGet, noteSet, calEvents, setCalEvents, trainerPhone }) {
  const [text, setText] = useState("");
  const [view, setView] = useState("list");
  const [showAdd, setShowAdd] = useState(false);
  const [editId, setEditId] = useState(null);
  const [editText, setEditText] = useState("");
  const [delId, setDelId] = useState(null);
  const [cPdfLight, setCPdfLight] = useState(true);
  const [cPdfPrev, setCPdfPrev] = useState(null);
  const touchX = useRef(null);
  const today = localKey(new Date());
  const [logDk, setLogDk] = useState(today);
  const todayLog = dailyLog[today] || {};

  const setDay = (patch) => {
    const next = { ...dailyLog, [today]: { ...todayLog, ...patch } };
    /* keep photos for 14 days only — protects browser storage limits */
    const cutoff = localKey(new Date(Date.now() - 14 * 864e5));
    Object.keys(next).forEach((k) => { if (k < cutoff && next[k]?.photo) next[k] = { ...next[k], photo: null }; });
    setDailyLog(next);
  };

  const sendWeek = async () => {
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return localKey(d); }).reverse();
    const lines = days.map((k) => {
      const l = dailyLog[k];
      if (!l) return `${k}: no log`;
      const done = LOG_ITEMS.filter(([key]) => l[key] === true).map(([, lab]) => lab).join(", ");
      const missed = LOG_ITEMS.filter(([key]) => l[key] === false).map(([, lab]) => lab).join(", ");
      return `${k}: done — ${done || "none"}${missed ? ` · missed — ${missed}` : ""}${l.photo ? " · photo taken" : ""}`;
    });
    const txt = `PDray Performance weekly log — ${profile?.name?.trim() || "Client"}\n${lines.join("\n")}`;
    try { if (navigator.share) { await navigator.share({ text: txt }); return; } } catch {}
    try { await navigator.clipboard.writeText(txt); alert("Your week is copied — paste it into a text to your coach, and attach your photos to the same message."); }
    catch { alert(txt); }
  };

  const logDays = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - i); return localKey(d); });
  const [notifStatus, setNotifStatus] = useState(typeof Notification !== "undefined" ? Notification.permission : "unsupported");

  const add = () => {
    if (!text.trim()) return;
    setCommitments([...commitments, { id: Date.now().toString(), text: text.trim(), checks: [], reminder: null }]);
    setText("");
  };

  const toggle = (id) => {
    const day = canLogDay(logDk) ? logDk : today;
    setCommitments(commitments.map((c) => {
      if (c.id !== id) return c;
      const has = c.checks.includes(day);
      return { ...c, checks: has ? c.checks.filter((d) => d !== day) : [...c.checks, day] };
    }));
  };

  const streak = (c) => {
    let s = 0;
    const d = new Date();
    for (let guard = 0; guard < 3660; guard++) {
      const key = localKey(d);
      if (c.checks.includes(key)) { s++; d.setDate(d.getDate() - 1); }
      else if (key === today) { d.setDate(d.getDate() - 1); }
      else if (!dayCounts(d) && !(acctWin.start && key < acctWin.start)) { d.setDate(d.getDate() - 1); } /* excused day — streak carries over */
      else break;
    }
    return s;
  };

  const last7 = (c) => {
    let n = 0;
    const d = new Date();
    for (let i = 0; i < 7; i++) {
      if (c.checks.includes(localKey(d))) n++;
      d.setDate(d.getDate() - 1);
    }
    return n;
  };
  const commitInfo = (c) => {
    const s0 = streak(c);
    const bits = [`Streak: ${s0} day${s0 === 1 ? "" : "s"}`, `Last 7 days: ${last7(c)}/7`];
    const r = c.reminder;
    if (r && r.enabled && r.dueTime) {
      const [h, m] = r.dueTime.split(":").map(Number);
      bits.push(`Reminder: ${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`);
    }
    return bits.join("  ·  ");
  };

  const enableNotifs = async () => {
    if (typeof Notification === "undefined") return false;
    if (Notification.permission === "granted") { setNotifStatus("granted"); return true; }
    try {
      const p = await Notification.requestPermission();
      setNotifStatus(p);
      return p === "granted";
    } catch { return false; }
  };

  const setReminder = (id, patch) => {
    setCommitments(commitments.map((c) =>
      c.id === id
        ? { ...c, reminder: { enabled: false, lead: "30 min", dueTime: "18:00", dueDate: "", ...(c.reminder || {}), ...patch } }
        : c
    ));
  };

  const toggleReminder = async (c) => {
    const enabling = !c.reminder?.enabled;
    if (enabling) await enableNotifs();
    setReminder(c.id, { enabled: enabling });
  };

  /* when should this commitment's reminder fire? */
  const triggerFor = (c) => {
    const r = c.reminder;
    if (!r?.enabled) return null;
    const [hh, mm] = (r.dueTime || "18:00").split(":").map(Number);
    let due;
    if (r.lead === "1 day" || r.lead === "1 week") {
      if (!r.dueDate) return null;
      due = new Date(`${r.dueDate}T00:00`);
      if (isNaN(due)) return null;
    } else {
      due = new Date();
    }
    due.setHours(hh, mm, 0, 0);
    return new Date(due.getTime() - LEAD_MS[r.lead]);
  };

  /* reminder loop — checks every 20s while the app is open */
  useEffect(() => {
    const iv = setInterval(() => {
      const now = new Date();
      let changed = false;
      const updated = commitments.map((c) => {
        const trig = triggerFor(c);
        if (!trig) return c;
        const key = trig.toISOString().slice(0, 16);
        const dayKey = localKey(now);
        const withinWindow = now >= trig && now - trig < 2 * 60e3;
        if (withinWindow && c.lastNotified !== key && !c.checks.includes(dayKey)) {
          try {
            if (typeof Notification !== "undefined" && Notification.permission === "granted") {
              new Notification("pdray / performance", { body: `Reminder: ${c.text}` });
            }
          } catch {}
          changed = true;
          return { ...c, lastNotified: key };
        }
        return c;
      });
      if (changed) setCommitments(updated);
    }, 20000);
    return () => clearInterval(iv);
  }, [commitments]);

  useAcctWindow();
  const commitPctOver = (c, n) => {
    const createdK = [acctKey(new Date(parseInt(c.id, 10) || Date.now())), ...(c.checks || [])].sort()[0];
    let got = 0, den = 0;
    for (let i = 0; i < n; i++) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const k = acctKey(d);
      if (k < createdK || !dayCounts(d)) continue;
      den++;
      if ((c.checks || []).includes(k)) got++;
    }
    return den ? Math.round((got / den) * 100) : null;
  };
  const overallOver = (n) => {
    const vals = commitments.map((c) => commitPctOver(c, n)).filter((v) => v != null);
    return vals.length ? Math.round(vals.reduce((a, v) => a + v, 0) / vals.length) : null;
  };

  return (
    <div
      onPointerDown={(e) => { touchX.current = { x: e.clientX, y: e.clientY }; }}
      onPointerUp={(e) => {
        if (!touchX.current) return;
        const dx = e.clientX - touchX.current.x;
        const dy = Math.abs(e.clientY - touchX.current.y);
        touchX.current = null;
        if (dy > 60) return;
        if (dx > 80) setView("calendar");
        if (dx < -80) setView("list");
      }}>
      {commitments.length > 0 && (
        <div style={{ marginBottom: 18 }}>
          <TriBanner label="Commitment accountability" day={overallOver(1)} week={overallOver(7)} month={overallOver(30)}
            caption="All commitments combined. 80% or higher glows green." />
        </div>
      )}
      <div style={{ marginBottom: 18 }}>
        <QuickLog kind="track" dk={logDk} value={noteGet("quick", "track", logDk) || ""} onSave={(v) => noteSet("quick", "track", v, logDk)}
          items={commitments.map((c) => ({ id: c.id, label: c.text }))} phone={trainerPhone}
          isChecked={(id) => !!(commitments.find((c) => c.id === id) || { checks: [] }).checks.includes(logDk)}
          onApply={(m) => {
            const day = canLogDay(logDk) ? logDk : today;
            setCommitments(commitments.map((c) => {
              if (!m[c.id]) return c;
              const has = c.checks.includes(day);
              if (m[c.id] === "done" && !has) return { ...c, checks: [...c.checks, day] };
              if (m[c.id] === "missed" && has) return { ...c, checks: c.checks.filter((d) => d !== day) };
              return c;
            }));
          }} />
      </div>
      {/* view switch — or swipe */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
          {[["list", "Track"], ["calendar", "Calendar"], ["photos", "Photos"]].map(([id, lab]) => (
            <button key={id} onClick={() => setView(id)} className="uppercase"
              style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", padding: "8px 14px", border: "none", cursor: "pointer", background: view === id ? SATIN : "transparent", color: view === id ? "#fff" : MUTED }}>
              {lab}
            </button>
          ))}
        </div>
        <button onClick={() => setShowAdd(true)} aria-label="Add a commitment" title="Add a commitment"
          style={{ background: SATIN, border: "none", borderRadius: 99, width: 34, height: 34, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, boxShadow: "0 3px 10px rgba(232,64,47,0.35)" }}>
          <Plus size={18} color="#fff" strokeWidth={2.5} />
        </button>
      </div>

      {delId && (
        <div onClick={() => setDelId(null)} style={{ position: "fixed", inset: 0, zIndex: 320, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(380px, 100%)", background: SURFACE, border: `1px solid ${LINE}`, borderTop: `2px solid ${RED}`, borderRadius: 16, padding: 18 }}>
            <Eyebrow>Delete commitment?</Eyebrow>
            <p style={{ ...fontBody, color: PAPER, fontSize: 13.5, marginTop: 10, lineHeight: 1.5 }}>
              "{(commitments.find((x) => x.id === delId) || {}).text}"
            </p>
            <p style={{ ...fontBody, color: MUTED, fontSize: 11.5, marginTop: 4 }}>
              This also removes its streak, reminders, and calendar block. There's no undo.
            </p>
            <div className="flex gap-2 mt-4">
              <Btn onClick={() => { setCommitments(commitments.filter((x) => x.id !== delId)); setDelId(null); }} style={{ flex: 1, justifyContent: "center" }}>
                <Trash2 size={14} /> Delete
              </Btn>
              <Btn variant="ghost" onClick={() => setDelId(null)}>Cancel</Btn>
            </div>
          </div>
        </div>
      )}

      {showAdd && (
        <div onClick={() => setShowAdd(false)} style={{ position: "fixed", inset: 0, zIndex: 320, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: "min(420px, 100%)", background: SURFACE, border: `1px solid ${LINE}`, borderTop: `2px solid ${RED}`, borderRadius: 16, padding: 18 }}>
            <div className="flex items-center justify-between">
              <Eyebrow>Make a commitment</Eyebrow>
              <button onClick={() => setShowAdd(false)} aria-label="Close" style={{ background: "none", border: "none", cursor: "pointer" }}><X size={16} color={MUTED} /></button>
            </div>
            <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
              Write it down, check it off daily, protect the streak. You can add reminders, calendar blocks, and edits after it's on the list.
            </p>
            <div className="flex gap-2 mt-3">
              <input autoFocus style={inputStyle} placeholder="e.g. Hit 150g protein every day" value={text} onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { add(); setShowAdd(false); } }} />
              <Btn onClick={() => { add(); setShowAdd(false); }}><Plus size={14} /></Btn>
            </div>
            {notifStatus === "denied" && (
              <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8 }}>
                Notifications are blocked in your browser settings — allow them for this site to get reminders.
              </p>
            )}
          </div>
        </div>
      )}

      {view === "photos" ? (
        <div className="space-y-5">
          <WeighInsCard profile={profile} setProfile={setProfile} progress={progress} setProgress={setProgress} />
          <PhotoHistoryCard snaps={snaps} dailyLog={dailyLog} progress={progress} />
        </div>
      ) : view === "calendar" ? (
        <div className="space-y-5">
          <CommitCalendar commitments={commitments} setCommitments={setCommitments} events={calEvents} setEvents={setCalEvents} />
        </div>
      ) : (
    <div className="space-y-5">
      {/* accountability stats */}
      {commitments.length > 0 && (
        <>
          <Card>
            <Eyebrow>By commitment</Eyebrow>
            <div className="mt-3 space-y-2">
              {commitments.map((c) => {
                const pw = commitPctOver(c, 7), pm = commitPctOver(c, 30);
                const show = (v) => (v == null ? "—" : `${v}%`);
                return (
                  <div key={c.id} className="flex items-center justify-between gap-3">
                    <span style={{ ...fontBody, color: PAPER, fontSize: 12.5, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.text}</span>
                    <span className="flex items-center gap-2" style={{ flexShrink: 0 }}>
                      <span style={{ width: 60, height: 5, background: SURFACE2, borderRadius: 99, overflow: "hidden", display: "inline-block" }}>
                        <span style={{ display: "block", width: `${pw || 0}%`, height: "100%", background: pctColor(pw), borderRadius: 99 }} />
                      </span>
                      <span style={{ ...fontMono, fontSize: 11.5, color: pw == null ? MUTED : pctColor(pw), width: 60, textAlign: "right" }}>wk {show(pw)}</span>
                      <span style={{ ...fontMono, fontSize: 11.5, color: pm == null ? MUTED : pctColor(pm), width: 60, textAlign: "right" }}>mo {show(pm)}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        </>
      )}

      <Card>
        <Eyebrow>Make a commitment</Eyebrow>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>
          Write it down, check it off daily, protect the streak. Turn on reminders so it never slips.
        </p>
        <div className="flex gap-2 mt-3">
          <input style={inputStyle} placeholder="e.g. Hit 150g protein every day" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <Btn onClick={add}><Plus size={14} /></Btn>
        </div>
        {notifStatus === "denied" && (
          <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8 }}>
            Notifications are blocked in your browser settings — allow them for this site to get reminders.
          </p>
        )}
      </Card>

      <WeeklyCheckIn trainerPhone={trainerPhone} profile={profile} />

      {commitments.length > 0 && <LogDayPicker value={logDk} what="commitment" onChange={(o) => setLogDk(o.k)} />}

      {commitments.length === 0 ? (
        <Card>
          <p style={{ ...fontBody, color: MUTED, fontSize: 13 }}>No commitments yet. Tap the red + up top to add your first one — start with something you can do every single day.</p>
        </Card>
      ) : (
        <>
        <div className="flex items-center gap-1" style={{ ...fontBody, color: MUTED, fontSize: 11, marginBottom: -8 }}>Drag <Grip hint size={12} /> to reorder commitments</div>
        <DragList items={commitments} handle gap={20} keyOf={(c) => c.id}
          onMove={(a, b) => setCommitments(moveItem(commitments, a, b))}
          render={(c) => {
          const done = c.checks.includes(logDk);
          const rOn = c.reminder?.enabled;
          const r = c.reminder || { lead: "30 min", dueTime: "18:00", dueDate: "" };
          const needsDate = r.lead === "1 day" || r.lead === "1 week";
          return (
            <Card style={{ borderColor: done ? RED : LINE }}>
              <div className="flex items-center justify-between gap-3">
                <div data-drag-handle className="flex items-center gap-3" style={{ flex: 1 }}>
                  <Grip size={14} />
                  <button onClick={() => toggle(c.id)}
                    style={{
                      width: 26, height: 26, borderRadius: 8, flexShrink: 0,
                      background: done ? SATIN : "transparent", border: `2px solid ${done ? RED : MUTED}`,
                      cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                    }}>
                    {done && <Check size={14} color={PAPER} />}
                  </button>
                  {editId === c.id ? (
                    <input autoFocus style={{ ...inputStyle, padding: "7px 10px", fontSize: 13 }} value={editText}
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && editText.trim()) { setCommitments(commitments.map((x) => x.id === c.id ? { ...x, text: editText.trim() } : x)); setEditId(null); } if (e.key === "Escape") setEditId(null); }} />
                  ) : (
                    <span style={{ ...fontBody, color: PAPER, fontSize: 14 }}>{c.text}</span>
                  )}
                </div>
                {editId === c.id ? (
                  <button onClick={() => { if (editText.trim()) setCommitments(commitments.map((x) => x.id === c.id ? { ...x, text: editText.trim() } : x)); setEditId(null); }}
                    aria-label="Save commitment" style={{ background: GREEN, border: "none", borderRadius: 8, width: 28, height: 28, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
                    <Check size={15} color="#fff" strokeWidth={3} />
                  </button>
                ) : (
                  <button onClick={() => { setEditId(c.id); setEditText(c.text); }} aria-label="Edit commitment" title="Edit"
                    style={{ background: "none", border: "none", cursor: "pointer", marginRight: 2 }}>
                    <Pencil size={14} color={RED} />
                  </button>
                )}
                <button onClick={() => setDelId(c.id)} aria-label="Delete commitment" style={{ background: "none", border: "none", cursor: "pointer" }}>
                  <Trash2 size={14} color={MUTED} />
                </button>
              </div>
              <div className="flex items-center gap-4 mt-3" style={{ paddingLeft: 38 }}>
                <span className="flex items-center gap-1" style={{ ...fontMono, color: RED, fontSize: 12 }}>
                  <Flame size={13} /> {streak(c)} day streak
                </span>
                <span style={{ ...fontMono, color: MUTED, fontSize: 12 }}>{last7(c)}/7 this week</span>
              </div>
              <div style={{ paddingLeft: 38 }}>
                <NoteBox compact placeholder="Today's note for your coach (optional) — e.g. did 20 min instead of 30"
                  value={noteGet("commits", c.id, logDk)} onSave={(t) => noteSet("commits", c.id, t, logDk)} />
              </div>

              {/* calendar block controls */}
              <div style={{ paddingLeft: 38, marginTop: 10 }}>
                <button onClick={() => setCommitments(commitments.map((x) => x.id === c.id ? { ...x, cal: { start: "09:00", mins: "90", color: "red", ...(x.cal || {}), on: !x.cal?.on } } : x))}
                  className="flex items-center gap-2" style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  <div style={{ width: 36, height: 20, borderRadius: 99, position: "relative", transition: "background .15s", background: c.cal?.on ? SATIN : SURFACE2, border: `1px solid ${c.cal?.on ? RED : LINE}` }}>
                    <div style={{ width: 14, height: 14, borderRadius: 99, background: c.cal?.on ? "var(--on-satin)" : PAPER, boxShadow: "0 1px 3px rgba(0,0,0,0.35)", position: "absolute", top: 2, left: c.cal?.on ? 18 : 2, transition: "left .15s" }} />
                  </div>
                  <CalendarDays size={13} color={c.cal?.on ? RED : MUTED} />
                  <span style={{ ...fontBody, color: c.cal?.on ? PAPER : MUTED, fontSize: 12 }}>
                    {c.cal?.on ? "On the calendar" : "Block time on calendar"}
                  </span>
                </button>
                {c.cal?.on && (
                  <div className="flex gap-2 flex-wrap items-center mt-2">
                    {(() => {
                      const [H, M] = (c.cal.start || "09:00").split(":").map(Number);
                      const h12 = H % 12 || 12;
                      const ap = H >= 12 ? "PM" : "AM";
                      const selStyle = { ...inputStyle, width: "auto", padding: "7px 8px", fontSize: 12 };
                      const setCal = (patch) => setCommitments(commitments.map((x) => x.id === c.id ? { ...x, cal: { ...x.cal, ...patch } } : x));
                      const setT = (hh, mm, a) => setCal({ start: `${String((hh % 12) + (a === "PM" ? 12 : 0)).padStart(2, "0")}:${String(mm).padStart(2, "0")}` });
                      return (
                        <>
                          <select style={selStyle} value={h12} onChange={(e) => setT(parseInt(e.target.value, 10), M, ap)}>
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <option key={n} value={n}>{n}</option>)}
                          </select>
                          <select style={selStyle} value={M} onChange={(e) => setT(h12, parseInt(e.target.value, 10), ap)}>
                            {[0, 15, 30, 45].map((n) => <option key={n} value={n}>{String(n).padStart(2, "0")}</option>)}
                          </select>
                          <select style={selStyle} value={ap} onChange={(e) => setT(h12, M, e.target.value)}>
                            <option>AM</option>
                            <option>PM</option>
                          </select>
                          <span style={{ ...fontBody, color: MUTED, fontSize: 12 }}>for</span>
                          <select style={selStyle} value={c.cal.mins || "90"} onChange={(e) => setCal({ mins: e.target.value })}>
                            {DUR_OPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                          </select>
                          <span className="flex items-center gap-1">
                            {Object.entries(CAL_COLORS).map(([k, col]) => (
                              <button key={k} onClick={() => setCal({ color: k })} title={k} aria-label={`Color ${k}`}
                                style={{ width: 18, height: 18, borderRadius: 99, background: col.bg, cursor: "pointer", border: (c.cal.color || "red") === k ? `2px solid ${PAPER}` : `1px solid ${LINE}`, boxShadow: (c.cal.color || "red") === k ? `0 0 0 1px ${RED}` : "none" }} />
                            ))}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* reminder controls */}
              <div style={{ paddingLeft: 38, marginTop: 10 }}>
                <button onClick={() => toggleReminder(c)} className="flex items-center gap-2"
                  style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                  <div style={{
                    width: 36, height: 20, borderRadius: 99, position: "relative", transition: "background .15s",
                    background: rOn ? SATIN : SURFACE2, border: `1px solid ${rOn ? RED : LINE}`,
                  }}>
                    <div style={{
                      width: 14, height: 14, borderRadius: 99, background: rOn ? "var(--on-satin)" : PAPER, boxShadow: "0 1px 3px rgba(0,0,0,0.35)", position: "absolute", top: 2,
                      left: rOn ? 18 : 2, transition: "left .15s",
                    }} />
                  </div>
                  <Bell size={13} color={rOn ? RED : MUTED} />
                  <span style={{ ...fontBody, color: rOn ? PAPER : MUTED, fontSize: 12 }}>
                    {rOn ? "Reminders on" : "Remind me"}
                  </span>
                </button>

                {rOn && (
                  <div className="mt-2 space-y-2">
                    <div className="flex gap-2 flex-wrap items-center">
                      <select style={{ ...inputStyle, width: "auto", padding: "7px 10px", fontSize: 12 }}
                        value={r.lead} onChange={(e) => setReminder(c.id, { lead: e.target.value })}>
                        {LEADS.map((l) => <option key={l}>{l}</option>)}
                      </select>
                      <span style={{ ...fontBody, color: MUTED, fontSize: 12 }}>before</span>
                      {(() => {
                        const [H, M] = (r.dueTime || "18:00").split(":").map(Number);
                        const h12 = H % 12 || 12;
                        const ap = H >= 12 ? "PM" : "AM";
                        const selStyle = { ...inputStyle, width: "auto", padding: "7px 8px", fontSize: 12 };
                        const setT = (hh, mm, a) => setReminder(c.id, { dueTime: `${String((hh % 12) + (a === "PM" ? 12 : 0)).padStart(2, "0")}:${String(mm).padStart(2, "0")}` });
                        const mins = [0, 15, 30, 45].includes(M) ? [0, 15, 30, 45] : [M, 0, 15, 30, 45];
                        return (
                          <>
                            <select style={selStyle} value={h12} onChange={(e) => setT(parseInt(e.target.value, 10), M, ap)}>
                              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <option key={n} value={n}>{n}</option>)}
                            </select>
                            <select style={selStyle} value={M} onChange={(e) => setT(h12, parseInt(e.target.value, 10), ap)}>
                              {mins.map((n) => <option key={n} value={n}>{String(n).padStart(2, "0")}</option>)}
                            </select>
                            <select style={selStyle} value={ap} onChange={(e) => setT(h12, M, e.target.value)}>
                              <option>AM</option>
                              <option>PM</option>
                            </select>
                          </>
                        );
                      })()}
                      {needsDate && (
                        <input type="date" style={{ ...inputStyle, width: "auto", padding: "7px 10px", fontSize: 12 }}
                          value={r.dueDate} onChange={(e) => setReminder(c.id, { dueDate: e.target.value })} />
                      )}
                    </div>
                    <p style={{ ...fontBody, color: MUTED, fontSize: 11 }}>
                      {needsDate
                        ? `You'll get a heads-up ${r.lead} before the deadline you set.`
                        : `You'll get a nudge ${r.lead} before ${fmt12(r.dueTime)} each day it's unchecked.`}
                      {" "}Reminders fire while the app is open in your browser.
                    </p>
                  </div>
                )}
              </div>
            </Card>
          );
        }} />
        <Card>
          <Eyebrow>Save your commitments</Eyebrow>
          <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>Keep the whole list with your streaks — as a PDF, or as a picture in your Photos.</p>
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            <Btn onClick={() => downloadCommitPdf(commitments, commitInfo, cPdfLight, false)}><Download size={14} /> Download PDF</Btn>
            <Btn onClick={() => downloadCommitPdf(commitments, commitInfo, cPdfLight, "image")}><ImageDown size={14} /> Save to Photos</Btn>
            <Btn variant="ghost" onClick={() => setCPdfPrev(downloadCommitPdf(commitments, commitInfo, cPdfLight, true))}>Preview</Btn>
            {cPdfPrev && <PdfPreviewOverlay url={cPdfPrev} title="Commitments PDF" onClose={() => setCPdfPrev(null)} />}
            <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
              {["White", "Dark"].map((m) => {
                const on = (m === "White") === cPdfLight;
                return (
                  <button key={m} onClick={() => setCPdfLight(m === "White")} className="uppercase"
                    style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.1em", padding: "7px 12px", border: "none", cursor: "pointer", background: on ? SATIN : "transparent", color: on ? "#fff" : MUTED }}>
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
        </Card>
        </>
      )}

    </div>
      )}
    </div>
  );
}

/* ====================================================================== */
/* TAB 5 — GROUPS (community feed)                                        */
/* ====================================================================== */
const POST_TAGS = ["Goal", "Progress", "Meal", "Workout", "Thought"];

/* curated media feed — real videos with thumbnails, plus live-search links */
const FEED_TOPICS = {
  Bodybuilding: [
    { v: "si2vi517BH4", t: "2026 Mr. Olympia Finals and Recap: Nick Walker wins", c: "Nick's Strength and Power" },
    { v: "roHQ3F7d9YQ", t: "How To Get Lean & STAY Lean Forever (Using Science)", c: "Jeff Nippard" },
  ],
  Nutrition: [
    { v: "Pok0Jg2JAkE", t: "The Smartest Way To Use Protein To Build Muscle (Science Explained)", c: "Jeff Nippard" },
    { v: "osqvOUJjaCo", t: "The Best Meal Plan To Build Muscle Faster (EAT LIKE THIS!)", c: "Jeremy Ethier" },
    { v: "YOPs3zUIMwU", t: "Beginner's Meal Prep Guide — All Calories & Macros", c: "Buff Dudes" },
    { t: "Examine — independent research on supplements & nutrition", d: "Evidence-based answers before you buy anything", u: "https://examine.com" },
    { t: "Precision Nutrition macro calculator", d: "Free calorie & macro targets for any goal", u: "https://www.precisionnutrition.com/nutrition-calculator" },
  ],
  Hyrox: [
    { v: "Qu_rcoH5ieA", t: "HYROX Pro Explains Mistakes to Avoid for Every Station", c: "Rich Ryan" },
    { v: "naJ-kDaaJns", t: "A new world champion — HYROX Elite 15 men's highlights", c: "HYROX" },
  ],
  Running: [
    { v: "dSRXMRkZM9U", t: "I ran the NYC Marathon — my first marathon ever", c: "Jen Lauren" },
    { v: "yqMYMu4Q2pM", t: "How To Prepare For An Ironman Triathlon", c: "Global Triathlon Network" },
    { v: "ZNs2qTXlRfg", t: "How to improve your VO₂ max as a beginner", c: "Peter Attia MD" },
  ],
  Athleticism: [
    { v: "7FYEeFt9PD8", t: "How To Jump Higher In Less Than 5 Minutes", c: "Isaiah Rivera" },
    { v: "jWJhJaXDo38", t: "Sprint Workout To Run Faster (approved by an Olympian)", c: "The Sprint Project" },
  ],
  Highlights: [
    { v: "YPl4kVPw8IY", t: "Greatest world records in sport history", c: "Wave of Trend" },
    { v: "Xw6k6Ma0oqo", t: "Royal Family — World of Dance front row", c: "Official World of Dance" },
  ],
};

/* ---------- iMessage-style chats ---------- */
const TAPBACKS = ["❤️", "👍", "👎", "😂", "‼️", "❓"];
const chatTime = (ts) => new Date(ts).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

function ChatAvatar({ name, size = 40 }) {
  return (
    <div style={{ width: size, height: size, borderRadius: 99, background: SURFACE2, border: `1px solid ${LINE}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
      <span style={{ ...fontDisplay, color: RED, fontSize: size * 0.42 }}>{(name || "?").trim()[0]?.toUpperCase() || "?"}</span>
    </div>
  );
}

function ChatMediaBtn({ onPick }) {
  const ref = useRef(null);
  return (
    <>
      <input ref={ref} type="file" accept="image/*,video/*" style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            if (f.type.startsWith("video/")) {
              if (f.size > 1500000) alert("That video is too big to attach — keep clips under ~10 seconds.");
              else { const r = new FileReader(); r.onload = () => onPick(r.result, true); r.readAsDataURL(f); }
            } else onPick(await compressImage(f, 700, 0.7), false);
          } catch { alert("Couldn't read that file."); }
          e.target.value = "";
        }} />
      <button onClick={() => ref.current?.click()} aria-label="Attach a photo or video"
        style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 99, width: 34, height: 34, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0 }}>
        <Camera size={16} color={RED} />
      </button>
    </>
  );
}

function ChatsPane({ profile, chats, setChats, registered }) {
  const me = profile.name?.trim() || "Me";
  const [activeId, setActiveId] = useState(null);
  const [composeOpen, setComposeOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [reactFor, setReactFor] = useState(null);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState([]);
  const [gname, setGname] = useState("");
  const endRef = useRef(null);
  const active = (chats || []).find((c) => c.id === activeId);
  useEffect(() => { endRef.current?.scrollIntoView({ block: "nearest" }); }, [activeId, (active?.msgs || []).length]);

  const updateChat = (id, fn) => setChats((chats || []).map((c) => (c.id === id ? fn(c) : c)));
  const sendMsg = (payload) => {
    if (!active) return;
    const msg = { id: Date.now().toString(), from: "me", ts: Date.now(), reacts: {}, ...payload };
    updateChat(active.id, (c) => ({ ...c, msgs: [...(c.msgs || []), msg].slice(-200) }));
  };
  const toggleReact = (msgId, emoji) => {
    updateChat(active.id, (c) => ({
      ...c,
      msgs: c.msgs.map((m) => {
        if (m.id !== msgId) return m;
        const r = { ...(m.reacts || {}) };
        const who = new Set(r[emoji] || []);
        who.has(me) ? who.delete(me) : who.add(me);
        r[emoji] = [...who];
        if (!r[emoji].length) delete r[emoji];
        return { ...m, reacts: r };
      }),
    }));
    setReactFor(null);
  };
  const [sheet, setSheet] = useState(null); /* { id, confirm } */
  const togglePin = (id) => setChats((chats || []).map((c) => (c.id === id ? { ...c, pinned: !c.pinned, pinnedAt: c.pinned ? null : Date.now() } : c)));
  const deleteChat = (id) => { setChats((chats || []).filter((c) => c.id !== id)); if (activeId === id) setActiveId(null); };
  const people = registered.filter((n) => n.toLowerCase().includes(q.trim().toLowerCase()));
  const startChat = () => {
    if (!picked.length) return;
    const name = picked.length === 1 ? picked[0] : (gname.trim() || picked.slice(0, 3).join(", "));
    const existing = (chats || []).find((c) => c.members.join("|") === picked.join("|"));
    if (existing) { setActiveId(existing.id); }
    else {
      const c = { id: Date.now().toString(), name, members: picked, msgs: [] };
      setChats([c, ...(chats || [])]);
      setActiveId(c.id);
    }
    setComposeOpen(false); setPicked([]); setGname(""); setQ("");
  };

  /* ---- new chat screen ---- */
  if (composeOpen) return (
    <Card>
      <div className="flex items-center justify-between">
        <Eyebrow>New message</Eyebrow>
        <button onClick={() => setComposeOpen(false)} aria-label="Cancel" style={{ background: "none", border: "none", cursor: "pointer" }}><X size={16} color={MUTED} /></button>
      </div>
      <input style={{ ...inputStyle, marginTop: 10 }} placeholder="Search people in the program…" value={q} onChange={(e) => setQ(e.target.value)} />
      {picked.length > 1 && (
        <input style={{ ...inputStyle, marginTop: 8 }} placeholder="Group name (optional)" value={gname} onChange={(e) => setGname(e.target.value)} />
      )}
      <div className="mt-3 space-y-1" style={{ maxHeight: 260, overflowY: "auto" }}>
        {people.map((n) => {
          const on = picked.includes(n);
          return (
            <button key={n} onClick={() => setPicked(on ? picked.filter((x) => x !== n) : [...picked, n])}
              className="flex items-center gap-3 w-full" style={{ background: on ? "rgba(232,64,47,0.1)" : "none", border: "none", borderRadius: 12, padding: "8px 10px", cursor: "pointer", textAlign: "left" }}>
              <ChatAvatar name={n} size={34} />
              <span style={{ ...fontBody, color: PAPER, fontSize: 13.5, flex: 1 }}>{n}</span>
              <span style={{ width: 20, height: 20, borderRadius: 99, border: `1.5px solid ${on ? RED : LINE}`, background: on ? SATIN : "transparent", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                {on && <Check size={12} color="#fff" strokeWidth={3} />}
              </span>
            </button>
          );
        })}
        {q.trim() && !people.some((n) => n.toLowerCase() === q.trim().toLowerCase()) && (
          <button onClick={() => { setPicked([...picked, q.trim()]); setQ(""); }}
            className="flex items-center gap-3 w-full" style={{ background: "none", border: `1px dashed ${LINE}`, borderRadius: 12, padding: "8px 10px", cursor: "pointer", textAlign: "left" }}>
            <Plus size={16} color={RED} />
            <span style={{ ...fontBody, color: PAPER, fontSize: 13 }}>Add "{q.trim()}"</span>
          </button>
        )}
        {!people.length && !q.trim() && (
          <p style={{ ...fontBody, color: MUTED, fontSize: 12, padding: "6px 2px" }}>
            Nobody here yet — people show up as they register and post. You can also type any name to add them.
          </p>
        )}
      </div>
      {picked.length > 0 && (
        <div className="flex gap-1 mt-2 flex-wrap">
          {picked.map((n) => (
            <span key={n} style={{ ...fontBody, background: SURFACE2, border: `1px solid ${LINE}`, color: PAPER, fontSize: 11.5, borderRadius: 99, padding: "3px 10px" }}>{n}</span>
          ))}
        </div>
      )}
      <div className="mt-3">
        <Btn onClick={startChat} disabled={!picked.length} style={{ width: "100%", justifyContent: "center" }}>
          <MessageCircle size={14} /> {picked.length > 1 ? "Start group chat" : "Start chat"}
        </Btn>
      </div>
    </Card>
  );

  /* ---- conversation screen ---- */
  if (active) return (
    <Card style={{ padding: 0, overflow: "hidden", display: "flex", flexDirection: "column", height: "min(66vh, 620px)" }}>
      <div className="flex items-center gap-3" style={{ padding: "10px 14px", borderBottom: `1px solid ${LINE}`, flexShrink: 0 }}>
        <button onClick={() => setActiveId(null)} aria-label="Back to chats" style={{ background: "none", border: "none", cursor: "pointer", padding: 2 }}>
          <ChevronRight size={18} color={RED} style={{ transform: "rotate(180deg)" }} />
        </button>
        <ChatAvatar name={active.name} size={32} />
        <div style={{ minWidth: 0 }}>
          <div style={{ ...fontBody, color: PAPER, fontSize: 13.5, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{active.name}</div>
          <div style={{ ...fontBody, color: MUTED, fontSize: 10.5 }}>{active.members.length} {active.members.length === 1 ? "person" : "people"}</div>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "12px 12px 6px" }} onClick={() => setReactFor(null)}>
        {(active.msgs || []).length === 0 && (
          <p style={{ ...fontBody, color: MUTED, fontSize: 12, textAlign: "center", marginTop: 24 }}>
            Say something — tap and hold the camera-free zone… just kidding, type below. Tap a bubble to react.
          </p>
        )}
        {(active.msgs || []).map((m) => {
          const mine = m.from === "me";
          const reacts = Object.entries(m.reacts || {}).filter(([, who]) => who.length);
          return (
            <div key={m.id} className="flex" style={{ justifyContent: mine ? "flex-end" : "flex-start", marginBottom: reacts.length ? 18 : 8 }}>
              <div style={{ maxWidth: "78%", position: "relative" }}>
                {!mine && <div style={{ ...fontBody, color: MUTED, fontSize: 10, margin: "0 0 2px 10px" }}>{m.from}</div>}
                <button onClick={(e) => { e.stopPropagation(); setReactFor(reactFor === m.id ? null : m.id); }}
                  style={{ display: "block", textAlign: "left", width: "100%", background: mine ? SATIN : SURFACE2, color: mine ? "#fff" : PAPER, border: "none", borderRadius: 18, padding: m.photo ? 4 : "9px 13px", cursor: "pointer" }}>
                  {m.photo && (m.video
                    ? <video src={m.photo} controls playsInline style={{ maxWidth: "100%", borderRadius: 15, display: "block" }} />
                    : <img src={m.photo} alt="attachment" style={{ maxWidth: "100%", borderRadius: 15, display: "block" }} />)}
                  {m.text && <div style={{ ...fontBody, fontSize: 14, lineHeight: 1.45, whiteSpace: "pre-wrap", padding: m.photo ? "7px 9px 5px" : 0 }}>{m.text}</div>}
                </button>
                <div style={{ ...fontBody, color: MUTED, fontSize: 9, textAlign: mine ? "right" : "left", margin: "2px 6px 0" }}>{chatTime(m.ts)}</div>
                {reacts.length > 0 && (
                  <div style={{ position: "absolute", bottom: -12, [mine ? "left" : "right"]: 4, display: "flex", gap: 2 }}>
                    {reacts.map(([e, who]) => (
                      <span key={e} style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 99, padding: "1px 6px", fontSize: 11 }}>{e}{who.length > 1 ? ` ${who.length}` : ""}</span>
                    ))}
                  </div>
                )}
                {reactFor === m.id && (
                  <div onClick={(e) => e.stopPropagation()}
                    style={{ position: "absolute", top: -38, [mine ? "right" : "left"]: 0, background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 99, padding: "5px 8px", display: "flex", gap: 6, zIndex: 5, boxShadow: "0 6px 18px rgba(0,0,0,0.35)" }}>
                    {TAPBACKS.map((e) => (
                      <button key={e} onClick={() => toggleReact(m.id, e)} style={{ background: "none", border: "none", cursor: "pointer", fontSize: 16, padding: 0 }}>{e}</button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <div className="flex items-center gap-2" style={{ padding: "10px 12px", borderTop: `1px solid ${LINE}`, flexShrink: 0 }}>
        <ChatMediaBtn onPick={(data, vid) => sendMsg({ photo: data, video: vid })} />
        <input style={{ ...inputStyle, borderRadius: 99, flex: 1 }} placeholder="iMessage-style… type here" value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) { sendMsg({ text: draft.trim() }); setDraft(""); } }} />
        <button onClick={() => { if (draft.trim()) { sendMsg({ text: draft.trim() }); setDraft(""); } }} aria-label="Send"
          style={{ background: draft.trim() ? SATIN : SURFACE2, border: "none", borderRadius: 99, width: 34, height: 34, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", flexShrink: 0, transition: "background .15s" }}>
          <Send size={15} color={draft.trim() ? "#fff" : MUTED} style={{ marginLeft: -2, marginTop: 1 }} />
        </button>
      </div>
    </Card>
  );

  /* ---- chat list ---- */
  return (
    <div className="space-y-4">
      <div style={{ background: "rgba(232,64,47,0.08)", border: `1px dashed rgba(232,64,47,0.4)`, borderRadius: 12, padding: "9px 12px", ...fontBody, color: MUTED, fontSize: 11, lineHeight: 1.5 }}>
        Heads up: until accounts launch, messages save on this device only — the other person sees them when real accounts arrive. The full experience is ready and waiting.
      </div>
      <Card style={{ padding: 14 }}>
        <div className="flex items-center justify-between">
          <Eyebrow>Messages</Eyebrow>
          <button onClick={() => setComposeOpen(true)} aria-label="New message" title="New message"
            style={{ background: SATIN, border: "none", borderRadius: 99, width: 32, height: 32, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", boxShadow: "0 3px 10px rgba(232,64,47,0.35)" }}>
            <Pencil size={14} color="#fff" />
          </button>
        </div>
        {(chats || []).length === 0 ? (
          <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, marginTop: 12 }}>
            No conversations yet. Tap the red pencil to start a chat or group chat — search people in the program, or type any name.
          </p>
        ) : (
          <div className="mt-2">
            {(chats || []).some((c) => c.pinned) && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "14px 8px", padding: "10px 0 14px", borderBottom: `1px solid ${LINE}` }}>
                {(chats || []).filter((c) => c.pinned).sort((a, b) => (a.pinnedAt || 0) - (b.pinnedAt || 0)).map((c) => (
                  <PinnedChat key={c.id} chat={c} onOpen={() => setActiveId(c.id)} onMenu={() => setSheet({ id: c.id })} />
                ))}
              </div>
            )}
            {(chats || []).filter((c) => !c.pinned).map((c) => (
              <ChatRow key={c.id} chat={c} onOpen={() => setActiveId(c.id)} onMenu={() => setSheet({ id: c.id })}
                onPin={() => togglePin(c.id)} onDelete={() => setSheet({ id: c.id, confirm: true })} />
            ))}
            <p style={{ ...fontBody, color: MUTED, fontSize: 10.5, marginTop: 10, textAlign: "center" }}>Swipe a chat left to pin or delete · press and hold for more</p>
          </div>
        )}
      </Card>
      {sheet && (() => {
        const c = (chats || []).find((x) => x.id === sheet.id);
        if (!c) return null;
        const close = () => setSheet(null);
        const row = { width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: "14px 12px", border: "none", cursor: "pointer", background: "none", ...fontBody, fontSize: 15, fontWeight: 600 };
        return (
          <div onClick={close} style={{ position: "fixed", inset: 0, zIndex: 330, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: "16px 12px calc(16px + env(safe-area-inset-bottom))" }}>
            <div onClick={(e) => e.stopPropagation()} style={{ width: "min(420px, 100%)" }}>
              <div style={{ background: "var(--flat2)", border: `1px solid ${LINE}`, borderRadius: 16, overflow: "hidden" }}>
                <div style={{ padding: "14px 16px 12px", textAlign: "center", borderBottom: `1px solid ${LINE}` }}>
                  <div style={{ ...fontBody, color: PAPER, fontSize: 14, fontWeight: 700 }}>{sheet.confirm ? "Delete this conversation?" : c.name}</div>
                  {sheet.confirm && <div style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 3 }}>"{c.name}" and all its messages will be deleted from this device. This can't be undone.</div>}
                </div>
                {sheet.confirm ? (
                  <button className="pd-danger" onClick={() => { deleteChat(c.id); close(); }} style={row}><Trash2 size={16} /> Delete conversation</button>
                ) : (
                  <>
                    <button onClick={() => { togglePin(c.id); close(); }} style={{ ...row, color: PAPER, borderBottom: `1px solid ${LINE}` }}>
                      {c.pinned ? <PinOff size={16} /> : <Pin size={16} />} {c.pinned ? "Unpin" : "Pin"}
                    </button>
                    <button className="pd-danger" onClick={() => setSheet({ id: c.id, confirm: true })} style={row}><Trash2 size={16} /> Delete</button>
                  </>
                )}
              </div>
              <button onClick={close} style={{ ...row, marginTop: 8, background: "var(--flat2)", border: `1px solid ${LINE}`, borderRadius: 16, color: PAPER }}>Cancel</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

/* long-press (or right-click) to open the chat menu */
function useLongPress(onLong) {
  const t = useRef(null); const fired = useRef(false);
  const clear = () => { clearTimeout(t.current); };
  return {
    fired,
    start: () => { fired.current = false; clear(); t.current = setTimeout(() => { fired.current = true; try { navigator.vibrate && navigator.vibrate(12); } catch (e) {} onLong(); }, 480); },
    cancel: clear,
  };
}

function chatPreview(c) {
  const last = (c.msgs || [])[(c.msgs || []).length - 1];
  return { last, text: last ? (last.text || (last.video ? "Video" : "Photo")) : `${c.members.length} ${c.members.length === 1 ? "person" : "people"}` };
}

function PinnedChat({ chat, onOpen, onMenu }) {
  const lp = useLongPress(onMenu);
  return (
    <button onClick={() => { if (!lp.fired.current) onOpen(); }} onContextMenu={(e) => { e.preventDefault(); onMenu(); }}
      onPointerDown={lp.start} onPointerUp={lp.cancel} onPointerLeave={lp.cancel} onPointerCancel={lp.cancel}
      style={{ background: "none", border: "none", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 6, minWidth: 0, outline: "none", WebkitTouchCallout: "none", userSelect: "none" }}>
      <div style={{ position: "relative" }}>
        <ChatAvatar name={chat.name} size={62} />
        <span style={{ position: "absolute", right: -2, bottom: -2, width: 22, height: 22, borderRadius: 99, background: "var(--flat2)", border: `1px solid ${LINE}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <Pin size={11} color={PAPER} />
        </span>
      </div>
      <span style={{ ...fontBody, color: PAPER, fontSize: 12, fontWeight: 600, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{chat.name}</span>
    </button>
  );
}

function ChatRow({ chat, onOpen, onMenu, onPin, onDelete }) {
  const ACT = 148;
  const [dx, setDx] = useState(0);
  const [drag, setDrag] = useState(false);
  const st = useRef(null);
  const dragged = useRef(false);
  const lp = useLongPress(onMenu);
  const { last, text } = chatPreview(chat);
  const down = (e) => { st.current = { x: e.clientX, y: e.clientY, base: dx, moved: false, axis: null }; lp.start(); };
  const move = (e) => {
    const s0 = st.current; if (!s0) return;
    const mx = e.clientX - s0.x, my = e.clientY - s0.y;
    if (!s0.axis && (Math.abs(mx) > 8 || Math.abs(my) > 8)) { s0.axis = Math.abs(mx) > Math.abs(my) ? "x" : "y"; lp.cancel(); if (s0.axis === "x") { try { e.currentTarget.setPointerCapture(e.pointerId); } catch (er) {} } }
    if (s0.axis !== "x") return;
    s0.moved = true; setDrag(true);
    setDx(Math.max(-ACT - 30, Math.min(0, s0.base + mx)));
  };
  const up = () => {
    lp.cancel(); const s0 = st.current; st.current = null; setDrag(false);
    if (s0 && s0.moved) { dragged.current = true; setTimeout(() => { dragged.current = false; }, 60); setDx((v) => (v < -ACT / 2 ? -ACT : 0)); }
  };
  const click = () => {
    if (lp.fired.current || dragged.current) return;
    if (dx !== 0) { setDx(0); return; }
    onOpen();
  };
  const w = -dx;
  const actBtn = { border: "none", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, color: "#fff", ...fontBody, fontSize: 11, fontWeight: 700, overflow: "hidden", whiteSpace: "nowrap", flex: 1, textShadow: "none" };
  return (
    <div style={{ position: "relative", overflow: "hidden", borderBottom: `1px solid ${LINE}` }}>
      <div style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: w, display: "flex", transition: drag ? "none" : "width .22s ease" }}>
        <button onClick={() => { setDx(0); onPin(); }} aria-label="Pin chat" style={{ ...actBtn, background: "#4A4A52" }}><Pin size={16} />Pin</button>
        <button onClick={() => { setDx(0); onDelete(); }} aria-label="Delete chat" style={{ ...actBtn, background: "#D6402D" }}><Trash2 size={16} />Delete</button>
      </div>
      <button onClick={click} onContextMenu={(e) => { e.preventDefault(); onMenu(); }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => { if (st.current && !st.current.moved) { lp.cancel(); st.current = null; } }}
        className="flex items-center gap-3 w-full"
        style={{ background: "none", border: "none", padding: "11px 2px", cursor: "pointer", textAlign: "left", outline: "none", touchAction: "pan-y", WebkitTouchCallout: "none", userSelect: "none",
          transform: `translateX(${dx}px)`, transition: drag ? "none" : "transform .22s ease" }}>
        <ChatAvatar name={chat.name} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="flex items-center justify-between">
            <span style={{ ...fontBody, color: PAPER, fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{chat.name}</span>
            {last && <span style={{ ...fontBody, color: MUTED, fontSize: 10.5, flexShrink: 0, marginLeft: 8 }}>{chatTime(last.ts)}</span>}
          </div>
          <div style={{ ...fontBody, color: MUTED, fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginTop: 1 }}>{text}</div>
        </div>
        <ChevronRight size={15} color={RED} style={{ flexShrink: 0 }} />
      </button>
    </div>
  );
}

function GroupsTab({ profile, posts, setPosts, interests, setInterests, chats, setChats, registered, gview, setGview }) {
  const like = (id) => setPosts(posts.map((p) => (p.id === id ? { ...p, likes: (p.likes || 0) + 1 } : p)));
  const [drafts, setDrafts] = useState({});
  const comment = (id) => {
    const t = (drafts[id] || "").trim();
    if (!t) return;
    setPosts(posts.map((p) => p.id === id
      ? { ...p, comments: [...(p.comments || []), { id: Date.now().toString(), author: profile.name?.trim() || "Anonymous", text: t }].slice(-20) }
      : p));
    setDrafts({ ...drafts, [id]: "" });
  };

  const ago = (iso) => {
    const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return "just now";
    if (m < 60) return `${m}m ago`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ago`;
    return `${Math.floor(h / 24)}d ago`;
  };

  const activeTopics = interests && interests.length ? interests : Object.keys(FEED_TOPICS);
  const toggleTopic = (k) => {
    const cur = interests && interests.length ? interests : Object.keys(FEED_TOPICS);
    const next = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    setInterests(next.length ? next : Object.keys(FEED_TOPICS));
  };

  return (
    <div className="space-y-5">
      <div className="flex" style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden", width: "fit-content" }}>
        {[["feed", "Feed"], ["chats", "Chats"]].map(([id, lab]) => (
          <button key={id} onClick={() => setGview(id)} className="uppercase"
            style={{ ...fontDisplay, fontSize: 10.5, letterSpacing: "0.12em", padding: "8px 18px", border: "none", cursor: "pointer", background: gview === id ? SATIN : "transparent", color: gview === id ? "#fff" : MUTED }}>
            {lab}
          </button>
        ))}
      </div>

      {gview === "chats" ? (
        <ChatsPane profile={profile} chats={chats} setChats={setChats} registered={registered} />
      ) : (
      <>
      {/* for-you feed */}
      <Card>
        <div className="flex items-center justify-between">
          <Eyebrow>For you · The feed</Eyebrow>
          <Flame size={14} color={RED} />
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 6 }}>
          Pick your interests — fresh content from the sports and athletes you care about.
        </p>
        <div className="flex gap-2 mt-3 flex-wrap">
          {Object.keys(FEED_TOPICS).map((k) => {
            const on = activeTopics.includes(k);
            return (
              <button key={k} onClick={() => toggleTopic(k)}
                style={{ ...fontDisplay, fontSize: 10, letterSpacing: "0.12em", padding: "5px 12px", borderRadius: 99, cursor: "pointer", background: on ? SATIN : "transparent", color: on ? PAPER : MUTED, border: `1px solid ${on ? RED : LINE}` }} className="uppercase">
                {k}
              </button>
            );
          })}
        </div>
        <div className="mt-3 space-y-3">
          {activeTopics.flatMap((k) => (FEED_TOPICS[k] || []).map((it) => it.v ? (
            <button key={it.v} onClick={() => window.open(`https://www.youtube.com/watch?v=${it.v}`, "_blank")} className="w-full text-left"
              style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: 0, overflow: "hidden", cursor: "pointer", display: "block" }}>
              <div style={{ position: "relative" }}>
                <img src={`https://i.ytimg.com/vi/${it.v}/hqdefault.jpg`} alt={it.t} loading="lazy"
                  style={{ width: "100%", aspectRatio: "16/9", objectFit: "cover", display: "block" }} />
                <span style={{ position: "absolute", top: "50%", left: "50%", transform: "translate(-50%, -50%)", background: "rgba(226,4,41,0.92)", borderRadius: 99, width: 42, height: 42, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <Play size={18} color="#fff" fill="#fff" style={{ marginLeft: 3 }} />
                </span>
              </div>
              <div style={{ padding: "10px 12px" }}>
                <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600, lineHeight: 1.4 }}>{it.t}</div>
                <div style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 2 }}>{it.c} · YouTube · {k}</div>
              </div>
            </button>
          ) : (
            <button key={it.u} onClick={() => window.open(it.u, "_blank")} className="w-full text-left"
              style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: "10px 12px", cursor: "pointer", display: "block", width: "100%" }}>
              <div className="flex items-center justify-between">
                <div>
                  <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{it.t}</div>
                  <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{it.d} · {k}</div>
                </div>
                <ChevronRight size={14} color={RED} />
              </div>
            </button>
          )))}
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 10.5, marginTop: 10 }}>
          Links open the newest content on each topic. A fully personalized in-app feed arrives with accounts.
        </p>
      </Card>

      {posts.length === 0 ? (
        <Card>
          <p style={{ ...fontBody, color: MUTED, fontSize: 13 }}>
            Nothing here yet — share your first post from the grid on your Profile tab.
          </p>
        </Card>
      ) : (
        posts.map((p) => (
          <Card key={p.id} style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "14px 16px 10px" }}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div style={{
                    width: 32, height: 32, borderRadius: 99, background: SURFACE2, border: `1px solid ${LINE}`,
                    display: "flex", alignItems: "center", justifyContent: "center",
                    ...fontDisplay, color: RED, fontSize: 14,
                  }}>
                    {(p.author || "A")[0].toUpperCase()}
                  </div>
                  <div>
                    <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{p.author}</div>
                    <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{ago(p.date)}</div>
                  </div>
                </div>
                <span style={{ ...fontDisplay, color: RED, fontSize: 10, letterSpacing: "0.15em", border: `1px solid ${LINE}`, borderRadius: 99, padding: "3px 10px" }} className="uppercase">
                  {p.tag}
                </span>
              </div>
              {p.text && <p style={{ ...fontBody, color: PAPER, fontSize: 14, lineHeight: 1.55, marginTop: 10, whiteSpace: "pre-wrap" }}>{p.text}</p>}
            </div>
            {p.photo && <img src={p.photo} alt={`${p.tag} post by ${p.author}`} style={{ width: "100%", display: "block", maxHeight: 360, objectFit: "cover" }} />}
            <div style={{ padding: "10px 16px", borderTop: `1px solid ${LINE}` }}>
              <button onClick={() => like(p.id)} className="flex items-center gap-1"
                style={{ background: "none", border: "none", cursor: "pointer", ...fontMono, color: p.likes > 0 ? RED : MUTED, fontSize: 13 }}>
                <Heart size={15} fill={p.likes > 0 ? RED : "none"} color={p.likes > 0 ? RED : MUTED} /> {p.likes || 0}
              </button>
              {(p.comments || []).map((cm) => (
                <div key={cm.id} style={{ ...fontBody, fontSize: 12.5, marginTop: 8, lineHeight: 1.5 }}>
                  <span style={{ color: PAPER, fontWeight: 600 }}>{cm.author}</span>{" "}
                  <span style={{ color: MUTED }}>{cm.text}</span>
                </div>
              ))}
              <div className="flex gap-2 mt-2">
                <input style={{ ...inputStyle, padding: "7px 10px", fontSize: 12 }} placeholder="Add a comment…"
                  value={drafts[p.id] || ""} onChange={(e) => setDrafts({ ...drafts, [p.id]: e.target.value })}
                  onKeyDown={(e) => e.key === "Enter" && comment(p.id)} />
                <Btn variant="ghost" onClick={() => comment(p.id)} style={{ padding: "7px 12px" }}>Post</Btn>
              </div>
            </div>
          </Card>
        ))
      )}
      </>
      )}
    </div>
  );
}

/* ====================================================================== */
/* TAB 6 — AI COACH                                                       */
/* ====================================================================== */
function CoachTab({ profile, dietPrefs, plan }) {
  const [msgs, setMsgs] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const endRef = useRef(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, [msgs, loading]);

  const send = async () => {
    const q = input.trim();
    if (!q || loading) return;
    const next = [...msgs, { role: "user", content: q }];
    setMsgs(next);
    setInput("");
    setLoading(true);
    try {
      const context = `You are the in-app AI coach for a personal training program. The default program is a 6-day split: Mon legs (optional Hyrox/CrossFit-style circuit: 4 rounds of 0.7mi run + station — sled push 8x45lb plates 2 lengths, sled pull 5 plates 2 lengths, burpees 3.5 distances, lunges 70lb 4 distances), Tue chest/biceps, Wed back/triceps, Thu light legs/shoulders, Fri chest/biceps, Sat back/triceps, Sun rest. Clients can also build a custom split without the Hyrox day.
Client profile: ${JSON.stringify(profile)}. Diet prefs: ${JSON.stringify(dietPrefs)}. Plan: ${plan?.id || "none yet"}.
Answer questions and give recommendations tied to their goals. Be direct, encouraging, plain language, no markdown formatting, keep answers under 150 words unless asked for detail. For medical issues, recommend a professional.`;
      const apiMsgs = [
        { role: "user", content: context },
        { role: "assistant", content: "Understood. I'm ready to coach." },
        ...next,
      ];
      const txt = await askClaude(apiMsgs, 800);
      setMsgs([...next, { role: "assistant", content: txt }]);
    } catch {
      /* built-in engine takes over when external AI is unavailable */
      setMsgs([...next, { role: "assistant", content: localCoach(q, profile, dietPrefs) }]);
    }
    setLoading(false);
  };

  const starters = ["How do I pace the Hyrox runs?", "What should I eat before Monday legs?", "I can only train 4 days this week — what do I cut?"];

  return (
    <div className="flex flex-col" style={{ height: "100%", minHeight: 0 }}>
      <div className="flex-1 overflow-y-auto space-y-3 pr-1">
        {msgs.length === 0 && (
          <Card>
            <Eyebrow>Ask your AI coach</Eyebrow>
            <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>
              I know your split, your goals, and your diet preferences. Ask me anything.
            </p>
            <div className="flex flex-col gap-2 mt-3">
              {starters.map((s) => (
                <button key={s} onClick={() => setInput(s)} className="text-left"
                  style={{ ...fontBody, color: PAPER, fontSize: 13, background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px", cursor: "pointer" }}>
                  {s}
                </button>
              ))}
            </div>
          </Card>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div style={{
              maxWidth: "85%", padding: "10px 14px", borderRadius: 14,
              background: m.role === "user" ? SATIN : SURFACE,
              border: m.role === "user" ? "none" : `1px solid ${LINE}`,
              ...fontBody, color: PAPER, fontSize: 14, lineHeight: 1.55, whiteSpace: "pre-wrap",
            }}>
              {m.content}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ ...fontMono, color: MUTED, fontSize: 12 }} className="flex items-center gap-2">
            <RefreshCw size={12} className="animate-spin" /> coach is typing…
          </div>
        )}
        <div ref={endRef} />
      </div>
      <div className="flex gap-2 pt-3">
        <input style={inputStyle} placeholder="Ask about training, food, recovery…" value={input}
          onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
        <Btn onClick={send} disabled={loading}>Send</Btn>
      </div>
    </div>
  );
}

/* ====================================================================== */
/* TRAINER SETTINGS MODAL                                                 */
/* ====================================================================== */
function TrainerPanel({ trainerCfg, setTrainerCfg, onClose, bookings }) {
  const [venmo, setVenmo] = useState(trainerCfg.venmo || "");
  const [phone, setPhone] = useState(trainerCfg.phone || "");
  const [cName, setCName] = useState("");
  const [cPin, setCPin] = useState("");
  const [stripe, setStripe] = useState(trainerCfg.stripe || "");
  const [calendar, setCalendar] = useState(trainerCfg.calendar || "");
  const [pin, setPin] = useState("");
  const weekAgo = Date.now() - 7 * 24 * 3600e3;
  const thisWeek = (bookings || []).filter((b) => new Date(b.date).getTime() >= weekAgo);
  return (
    <div className="fixed inset-0 flex items-end justify-center" style={{ background: "rgba(0,0,0,0.7)", zIndex: 60 }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: SURFACE, borderTop: `2px solid ${RED}`, borderRadius: "18px 18px 0 0", padding: 20, width: "100%", maxWidth: 560, maxHeight: "85vh", overflowY: "auto" }}>
        <Eyebrow>Trainer settings</Eyebrow>
        <div className="space-y-3 mt-4">
          <Field label="Your cell number (clients text their daily check-ins here)">
            <input style={inputStyle} placeholder="e.g. +1 555 123 4567" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
          </Field>
          <Field label="Your Venmo username (clients pay you here)">
            <input style={inputStyle} placeholder="e.g. payton-trainer" value={venmo} onChange={(e) => setVenmo(e.target.value)} />
          </Field>
          <Field label="Stripe payment link (optional — from your Stripe dashboard)">
            <input style={inputStyle} placeholder="https://buy.stripe.com/…" value={stripe} onChange={(e) => setStripe(e.target.value)} />
          </Field>
          <Field label="Booking calendar link (Calendly, Google appointments, etc.)">
            <input style={inputStyle} placeholder="https://calendly.com/…" value={calendar} onChange={(e) => setCalendar(e.target.value)} />
          </Field>
          <Field label="Client PINs (each client signs in with theirs to open their own private space)">
            <div className="space-y-1" style={{ marginBottom: 8 }}>
              {[...DEFAULT_CLIENTS, ...(trainerCfg.clients || [])].map((c, i) => (
                <div key={c.pin} className="flex items-center justify-between" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "7px 12px" }}>
                  <span style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{c.name}</span>
                  <span className="flex items-center gap-2">
                    <span style={{ ...fontMono, color: RED, fontSize: 13, letterSpacing: "0.15em" }}>{c.pin}</span>
                    {i >= DEFAULT_CLIENTS.length && (
                      <button onClick={() => setTrainerCfg({ ...trainerCfg, clients: (trainerCfg.clients || []).filter((x) => x.pin !== c.pin) })}
                        aria-label={`Remove ${c.name}`} style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
                        <Trash2 size={13} color={MUTED} />
                      </button>
                    )}
                  </span>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <input style={{ ...inputStyle, flex: 2 }} placeholder="Client name" value={cName} onChange={(e) => setCName(e.target.value)} />
              <input style={{ ...inputStyle, flex: 1 }} placeholder="4-digit PIN" inputMode="numeric" maxLength={4} value={cPin} onChange={(e) => setCPin(e.target.value.replace(/\D/g, ""))} />
              <Btn variant="ghost" onClick={() => {
                if (!cName.trim() || cPin.length !== 4) return;
                const taken = [...DEFAULT_CLIENTS, ...(trainerCfg.clients || [])].some((x) => x.pin === cPin) || cPin === (trainerCfg.pin || "4343");
                if (taken) { alert("That PIN is taken — pick another."); return; }
                setTrainerCfg({ ...trainerCfg, clients: [...(trainerCfg.clients || []), { name: cName.trim(), pin: cPin }] });
                setCName(""); setCPin("");
              }}><Plus size={14} /></Btn>
            </div>
          </Field>
          <Field label="Change trainer PIN (optional)">
            <input style={inputStyle} placeholder="New 4-digit PIN" value={pin} onChange={(e) => setPin(e.target.value)} inputMode="numeric" />
          </Field>
        </div>

        <div className="mt-5" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 14 }}>
          <Eyebrow>On your schedule this week</Eyebrow>
          {thisWeek.length === 0 ? (
            <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 8 }}>No in-person sessions booked in the last 7 days.</p>
          ) : (
            <div className="mt-3 space-y-2">
              {thisWeek.map((b) => (
                <div key={b.id} className="flex items-center justify-between" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 10, padding: "10px 12px" }}>
                  <div className="flex items-center gap-2">
                    <CalendarDays size={14} color={RED} />
                    <span style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{b.name}</span>
                  </div>
                  <span style={{ ...fontMono, color: MUTED, fontSize: 11 }}>
                    {new Date(b.date).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-3 mt-5">
          <Btn onClick={() => { setTrainerCfg({ ...trainerCfg, venmo: venmo.trim(), stripe: stripe.trim(), calendar: calendar.trim(), phone: phone.trim(), ...(pin.trim() ? { pin: pin.trim() } : {}) }); onClose(); }}>
            Save settings
          </Btn>
          <Btn variant="ghost" onClick={onClose}>Cancel</Btn>
        </div>
      </div>
    </div>
  );
}

/* ====================================================================== */
/* LOGIN GATE — screen-recording-style preview + sign in                  */
/* ====================================================================== */
const AppleLogo = ({ s = 16 }) => (
  <svg viewBox="0 0 24 24" width={s} height={s} aria-hidden="true">
    <path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.03 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.56-1.702" />
  </svg>
);

const PREVIEW_FRAMES = [
  {
    title: "Train smarter", icon: Dumbbell,
    cap: "Follow your coach's split — or build a custom one with AI in seconds.",
    rows: ["MON · Legs — Hyrox/CrossFit circuit", "TUE · Chest & biceps", "WED · Back & triceps", "THU · Hyrox stations + shoulders"],
  },
  {
    title: "Fuel it right", icon: Utensils,
    cap: "Diet plans built around foods you actually eat — allergies excluded automatically.",
    rows: ["2,400 cal · 185g protein daily", "Meal 1 — eggs, oatmeal, berries", "Meal 2 — chicken, rice, veggies", "Rest day: drop 200 calories"],
  },
  {
    title: "Stay accountable", icon: CheckSquare,
    cap: "Daily commitments, streaks, and reminders that keep you honest.",
    rows: ["✓ Hit 150g protein — 12-day streak", "✓ 10k steps — 5/7 this week", "○ In bed by 10:30", "Reminder set · 30 min before 6 pm"],
  },
  {
    title: "Coached 24/7", icon: MessageCircle,
    cap: "A built-in AI coach that knows your program — plus your real trainer.",
    rows: ["You: What do I eat before legs?", "Coach: Carbs + protein, 90 min out…", "You: How do I pace the runs?", "Coach: A pace you could hold twice…"],
  },
  {
    title: "See the change", icon: Scale,
    cap: "Weigh-ins, front/back/side photos, and trends that prove it's working.",
    rows: ["Today · 182.4 lb (−6.2 lb total)", "Photos: front ✓ back ✓ side ✓", "BMI 24.1 · healthy range", "4-week trend ▁▂▄▆"],
  },
];

function LoginGate({ onLogin, onPin, onSite }) {
  const [pin, setPin] = useState("");
  const [pinErr, setPinErr] = useState(false);
  const [i, setI] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setI((x) => (x + 1) % PREVIEW_FRAMES.length), 3200);
    return () => clearInterval(iv);
  }, []);
  const f = PREVIEW_FRAMES[i];
  const Icon = f.icon;
  return (
    <div className="fixed inset-0 overflow-y-auto" style={{ background: INK, zIndex: 80 }}>
      <Blotches />
      {onSite && (
        <button onClick={onSite} className="flex items-center gap-1"
          style={{ ...fontBody, fontWeight: 600, fontSize: 14, color: PAPER, background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 10, padding: "8px 13px", cursor: "pointer", position: "absolute", top: "calc(16px + env(safe-area-inset-top))", left: 16, zIndex: 2 }}>
          <ChevronLeft size={16} /> Back to website
        </button>
      )}
      <div className="mx-auto px-5 py-8 flex flex-col" style={{ maxWidth: 420, minHeight: "100%", position: "relative", zIndex: 1, paddingTop: onSite ? "calc(72px + env(safe-area-inset-top))" : "calc(32px + env(safe-area-inset-top))" }}>
        <div className="flex items-baseline gap-2 justify-center">
          <span style={{ ...fontDisplay, fontStyle: "italic", color: PAPER, fontSize: 27, fontWeight: 400, textTransform: "lowercase" }}>pdray</span>
          <span style={{ color: RED, fontWeight: 700, fontSize: 22, transform: "skewX(-12deg)", display: "inline-block" }} aria-hidden="true">/</span>
          <span style={{ ...fontDisplay, color: PAPER, fontSize: 22, fontWeight: 400, letterSpacing: "0.18em" }}>PERFORMANCE</span>
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13, textAlign: "center", marginTop: 6 }}>
          Online personal training that actually sticks.
        </p>

        {/* screen-recording-style preview */}
        <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, overflow: "hidden", marginTop: 22 }}>
          <div className="flex gap-1" style={{ padding: "10px 12px 0" }}>
            {PREVIEW_FRAMES.map((_, j) => (
              <div key={j} style={{ flex: 1, height: 3, borderRadius: 99, background: j <= i ? SATIN : LINE, transition: "background .3s" }} />
            ))}
          </div>
          <div style={{ padding: 18 }}>
            <div className="flex items-center gap-2">
              <Icon size={16} color={RED} />
              <span style={{ ...fontDisplay, color: PAPER, fontSize: 15, letterSpacing: "0.08em" }} className="uppercase">{f.title}</span>
              <span className="flex items-center gap-1" style={{ ...fontMono, marginLeft: "auto", color: MUTED, fontSize: 10 }}>
                <span style={{ width: 7, height: 7, borderRadius: 99, background: SATIN, display: "inline-block", animation: "pdblink 1.2s infinite" }} /> PREVIEW
              </span>
            </div>
            <div className="mt-3 space-y-2" key={i} style={{ animation: "pdfade .45s ease" }}>
              {f.rows.map((r, k) => (
                <div key={k} style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 9, padding: "9px 12px", ...fontBody, color: PAPER, fontSize: 12.5 }}>
                  {r}
                </div>
              ))}
            </div>
            <p style={{ ...fontBody, color: MUTED, fontSize: 12.5, lineHeight: 1.55, marginTop: 12, marginBottom: 0 }}>{f.cap}</p>
          </div>
        </div>

        {/* sign in */}
        <div className="mt-6 space-y-3">
          <button onClick={() => onLogin("google")}
            className="w-full flex items-center justify-center gap-3"
            style={{ ...fontBody, background: "#FFFFFF", color: "#1F1F1F", border: "1px solid #DADCE0", borderRadius: 12, padding: "12px 16px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
            <GoogleLogo s={18} /> Continue with Google
          </button>
          <button onClick={() => onLogin("apple")}
            className="w-full flex items-center justify-center gap-3"
            style={{ ...fontBody, background: PAPER, color: INK, border: `1px solid ${PAPER}`, borderRadius: 12, padding: "12px 16px", fontSize: 15, fontWeight: 600, cursor: "pointer" }}>
            <AppleLogo s={18} /> Continue with Apple
          </button>
          <div className="flex items-center gap-2" style={{ marginTop: 4 }}>
            <div style={{ flex: 1, height: 1, background: LINE }} />
            <span style={{ ...fontDisplay, color: MUTED, fontSize: 9.5, letterSpacing: "0.16em" }} className="uppercase">or client sign-in</span>
            <div style={{ flex: 1, height: 1, background: LINE }} />
          </div>
          <div className="flex gap-2">
            <input inputMode="numeric" maxLength={4} placeholder="Your personal PIN" value={pin}
              onChange={(e) => { setPin(e.target.value.replace(/\D/g, "")); setPinErr(false); }}
              onKeyDown={(e) => { if (e.key === "Enter" && pin.length === 4) { if (!onPin(pin)) setPinErr(true); } }}
              style={{ ...fontBody, flex: 1, background: SURFACE2, border: `1px solid ${pinErr ? RED : LINE}`, borderRadius: 12, padding: "12px 16px", fontSize: 15, color: PAPER, letterSpacing: "0.3em", textAlign: "center", outline: "none" }} />
            <button onClick={() => { if (pin.length === 4 && !onPin(pin)) setPinErr(true); }}
              style={{ ...fontDisplay, background: SATIN, color: "#fff", border: "none", borderRadius: 12, padding: "12px 20px", fontSize: 12, letterSpacing: "0.1em", cursor: "pointer" }} className="uppercase">
              Enter
            </button>
          </div>
          {pinErr && <p style={{ ...fontBody, color: RED, fontSize: 11.5, margin: 0 }}>PIN not recognized — ask your trainer for your personal PIN.</p>}
          <button onClick={() => onLogin("guest")}
            className="w-full"
            style={{ ...fontBody, background: "none", color: MUTED, border: "none", fontSize: 13, cursor: "pointer", padding: 6 }}>
            Continue without an account
          </button>
          {onSite && (
            <button onClick={onSite} className="w-full flex items-center justify-center gap-1"
              style={{ ...fontBody, background: "none", color: PAPER, border: `1px solid ${LINE}`, borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: "pointer", padding: "11px 16px" }}>
              See coaching plans & pricing <ChevronRight size={15} color={RED} />
            </button>
          )}
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 11, textAlign: "center", marginTop: 10, lineHeight: 1.5 }}>
          Your training data is stored privately on this device.
        </p>
      </div>
    </div>
  );
}

/* ====================================================================== */
/* SITE PAGES — About / FAQ / Pricing                                     */
/* ====================================================================== */
const FaqItem = ({ q, a }) => (
  <details style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 10, padding: "12px 14px" }}>
    <summary style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600, cursor: "pointer" }}>{q}</summary>
    <p style={{ ...fontBody, color: MUTED, fontSize: 13, lineHeight: 1.65, marginTop: 8, marginBottom: 0 }}>{a}</p>
  </details>
);


function FaqPage({ onStart }) {
  return (
    <div className="space-y-5">
      <Card>
        <Eyebrow>FAQ · Training & health basics</Eyebrow>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13, lineHeight: 1.6, marginTop: 8 }}>
          Straight answers to the questions everyone asks — no fads, no bro-science.
        </p>
        <div className="mt-3 space-y-2">
          {INDUSTRY_FAQS.map((f) => <FaqItem key={f.q} q={f.q} a={f.a} />)}
        </div>
      </Card>
      <Card>
        <Eyebrow>FAQ · The program</Eyebrow>
        <div className="mt-3 space-y-2">
          {FAQS.map((f) => <FaqItem key={f.q} q={f.q} a={f.a} />)}
        </div>
        <div className="mt-5">
          <Btn onClick={onStart}>See plans & pricing <ChevronRight size={14} /></Btn>
        </div>
      </Card>
      <p style={{ ...fontBody, color: MUTED, fontSize: 11, lineHeight: 1.6 }}>
        This page is general education, not medical advice. Check with a healthcare professional before starting a new training or nutrition program, especially with existing conditions or injuries.
      </p>
    </div>
  );
}

function PricingPage({ plan, setPlan, profile, setProfile, trainerCfg, addBooking, onStart }) {
  const selected = plan ? PLANS.find((p) => p.id === plan.id) : null;
  const billing = plan?.billing === "pif" ? "pif" : "monthly";
  const addonOn = !!profile.addon && selected && !selected.noAddon;
  const charge = planCharge(selected, billing);
  const dueNow = charge ? charge.amount + (addonOn ? ADDON.price : 0) : 0;
  const pick = (id, b) => setPlan({ id, billing: b || billing, addon: profile.addon });
  const payVenmo = () => {
    const handle = trainerCfg.venmo || "your-trainer";
    const note = encodeURIComponent(`${selected.name}${selected.flat ? "" : billing === "pif" ? " (paid in full, 90 days)" : " (monthly)"}${addonOn ? " + weekly in-person training" : ""}`);
    window.open(`https://venmo.com/u/${handle}?txn=pay&amount=${dueNow}&note=${note}`, "_blank");
  };
  const payStripe = () => {
    if (trainerCfg.stripe) window.open(trainerCfg.stripe, "_blank");
    else alert("Your trainer hasn't connected a Stripe payment link yet. Use Venmo for now.");
  };
  const toggleAddon = () => {
    if (selected && selected.noAddon) return;
    const np = { ...profile, addon: !profile.addon };
    setProfile(np);
    if (plan) setPlan({ ...plan, addon: np.addon });
  };
  const yes = <Check size={13} color={GREEN} strokeWidth={3} />;
  const no = <X size={13} color={MUTED} />;
  const ROWS = [
    ["App & AI coach", yes, yes, yes, yes],
    ["Community chat", no, yes, yes, yes],
    ["Access to Payton", no, "1 mo", "Ongoing", "Priority"],
    ["Plan by Payton", no, yes, yes, yes],
    ["Check-ins", no, "Weekly", "2 wks", "Weekly"],
    ["1:1 call", no, no, "Optional", "Weekly"],
    ["Plan updates", "AI", "Once", "2 wks", "Weekly"],
    ["Replies", no, "24–48h", "24–48h", "Same day"],
    ["In-person add-on", no, yes, yes, yes],
    ["Minimum", "None", "1 mo", "3 mo", "3 mo"],
  ];
  const cellText = { ...fontBody, color: PAPER, fontSize: 10.5, textAlign: "center", padding: "8px 2px", lineHeight: 1.25 };
  const priceLine = (p) => p.flat
    ? <><span style={{ ...fontMono, fontSize: 22 }}>${money(p.price)}</span><div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{p.per}</div></>
    : <><span style={{ ...fontMono, fontSize: 22 }}>${money(p.monthly)}</span><span style={{ ...fontBody, color: MUTED, fontSize: 11 }}>/mo</span>
        <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>or ${money(p.pifTotal)} for {PIF_LABEL} paid in full</div></>;
  return (
    <div className="space-y-5">
      <Card>
        <Eyebrow>About PDray Performance</Eyebrow>
        <p style={{ ...fontBody, color: PAPER, fontSize: 15, lineHeight: 1.7, marginTop: 12 }}>
          PDray Performance is an online personal training program built on one idea: consistency beats complexity. A proven training split, food you'll actually eat, and accountability that keeps you showing up.
        </p>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13, lineHeight: 1.7, marginTop: 10, marginBottom: 0 }}>
          Every plan includes the full app. The difference between plans is how much of Payton you get — from an AI coach that builds everything for you, to weekly check-ins, calls, and a program rewritten around your progress.
        </p>
      </Card>

      <Card>
        <Eyebrow>How each plan works</Eyebrow>
        <div className="mt-3 space-y-3">
          {[
            ["Basic · $4.99 one-time", "You get the app and the AI as your coach. It builds your weekly split and meal plan, adjusts them when you ask, and answers your training and nutrition questions. You run it yourself — there's no direct access to Payton and no community chat."],
            ["One-Time · $500 for one month", "A month working directly with Payton. He writes your personalized training program and nutrition plan, checks in with you weekly, and answers your messages. You're in the community chat. It doesn't renew — after the month you keep the app and AI coach."],
            ["Standard Coaching · ongoing", "Everything in One-Time, month after month. A check-in every 2 weeks on your assigned day, an optional 15-minute call each time, and your program and nutrition updated after every check-in."],
            ["Pro Coaching · high accountability", "The closest Payton works with anyone. A weekly check-in on your assigned day, a weekly 15-minute call, Payton's personal number with same-day replies, your plan updated every week, and priority scheduling for in-person sessions."],
          ].map(([t, d]) => (
            <div key={t} style={{ borderLeft: `2px solid ${RED}`, paddingLeft: 10 }}>
              <div style={{ ...fontDisplay, color: PAPER, fontSize: 13, letterSpacing: "0.06em" }} className="uppercase">{t}</div>
              <p style={{ ...fontBody, color: MUTED, fontSize: 13, lineHeight: 1.6, marginTop: 4, marginBottom: 0 }}>{d}</p>
            </div>
          ))}
        </div>
        <div style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: "10px 12px", marginTop: 14 }}>
          <div style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.14em" }} className="uppercase">Monthly or paid in full</div>
          <p style={{ ...fontBody, color: PAPER, fontSize: 12.5, lineHeight: 1.6, margin: "4px 0 0" }}>
            Standard and Pro bill monthly with a 3-month minimum. After that you go month to month and can cancel anytime. Or pay for 90 days up front and save — Standard is $1,000 for 90 days (vs $1,050 month to month), Pro is $1,400 (vs $1,500).
          </p>
        </div>
      </Card>

      <Card style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ padding: "18px 18px 6px" }}><Eyebrow>Compare plans</Eyebrow></div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
            <colgroup><col style={{ width: "29%" }} /><col /><col /><col /><col /></colgroup>
            <thead>
              <tr>
                <th />
                {PLANS.map((p) => (
                  <th key={p.id} style={{ ...fontDisplay, color: plan?.id === p.id ? RED : PAPER, fontSize: 10, letterSpacing: "0.04em", padding: "8px 2px", fontWeight: 600 }} className="uppercase">
                    {p.name.replace(" Coaching", "")}
                    <div style={{ ...fontMono, color: MUTED, fontSize: 10, letterSpacing: 0, fontWeight: 400, marginTop: 2, textTransform: "none" }}>
                      {p.flat ? `$${money(p.price)}` : `$${money(p.monthly)}/mo`}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([label, ...vals], ri) => (
                <tr key={label} style={{ borderTop: `1px solid ${LINE}`, background: ri % 2 ? "transparent" : SURFACE2 }}>
                  <td style={{ ...fontBody, color: MUTED, fontSize: 11, padding: "8px 4px 8px 14px", lineHeight: 1.25 }}>{label}</td>
                  {vals.map((v, i) => (
                    <td key={i} style={cellText}>{typeof v === "string" ? v : <span style={{ display: "inline-flex" }}>{v}</span>}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <Eyebrow>Choose your plan</Eyebrow>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13, marginTop: 8, lineHeight: 1.5 }}>Tap a plan to select it. Standard and Pro have a 3-month minimum.</p>
        <div className="space-y-3 mt-3">
          {PLANS.map((p) => {
            const active = plan?.id === p.id;
            return (
              <div key={p.id} onClick={() => pick(p.id)}
                style={{ background: active ? SURFACE2 : "transparent", border: `1px solid ${active ? RED : LINE}`, borderRadius: 12, padding: 14, cursor: "pointer" }}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div style={{ ...fontDisplay, color: PAPER, fontSize: 18, letterSpacing: "0.05em" }} className="uppercase">{p.name}</div>
                    <div style={{ ...fontBody, color: MUTED, fontSize: 12 }}>{p.sub}</div>
                  </div>
                  <div className="text-right" style={{ color: active ? RED : PAPER, flexShrink: 0 }}>{priceLine(p)}</div>
                </div>
                <ul className="mt-2 space-y-1">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2" style={{ ...fontBody, color: MUTED, fontSize: 12 }}>
                      <Check size={12} color={RED} style={{ marginTop: 2, flexShrink: 0 }} /> {f}
                    </li>
                  ))}
                  {(p.excludes || []).map((f) => (
                    <li key={f} className="flex items-start gap-2" style={{ ...fontBody, color: MUTED, fontSize: 12, opacity: 0.75 }}>
                      <X size={12} color={MUTED} style={{ marginTop: 2, flexShrink: 0 }} /> {f}
                    </li>
                  ))}
                </ul>
                {p.store && <p style={{ ...fontBody, color: MUTED, fontSize: 11, margin: "8px 0 0" }}>{p.store}</p>}
                {active && !p.flat && (
                  <div className="flex mt-3" onClick={(e) => e.stopPropagation()} style={{ border: `1px solid ${LINE}`, borderRadius: 99, overflow: "hidden" }}>
                    {[["monthly", `Monthly · $${money(p.monthly)}/mo`], ["pif", `Paid in full · $${money(p.pifTotal)} / ${PIF_LABEL}`]].map(([b, lab]) => (
                      <button key={b} onClick={() => pick(p.id, b)} className="uppercase"
                        style={{ flex: 1, ...fontDisplay, fontSize: 10.5, letterSpacing: "0.08em", padding: "8px 6px", border: "none", cursor: "pointer",
                          background: billing === b ? SATIN : "transparent", color: billing === b ? "#fff" : MUTED }}>
                        {lab}
                      </button>
                    ))}
                  </div>
                )}
                {active && !p.flat && billing === "pif" && (
                  <p style={{ ...fontBody, color: GREEN, fontSize: 11.5, margin: "8px 0 0" }}>
                    ${money(p.pifTotal)} for {PIF_LABEL} — you save ${money(p.monthly * PIF_MONTHS - p.pifTotal)}.
                  </p>
                )}
                {active && (
                  <div style={{ ...fontDisplay, color: RED, fontSize: 11, letterSpacing: "0.15em", marginTop: 8 }} className="uppercase">Selected</div>
                )}
              </div>
            );
          })}
        </div>

        {/* in-person session add-on */}
        <div className="mt-5" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 16 }}>
          <div onClick={toggleAddon} className="flex items-center justify-between gap-3"
            style={{ border: `1px dashed ${addonOn ? RED : LINE}`, borderRadius: 12, padding: 14, cursor: selected && selected.noAddon ? "default" : "pointer", opacity: selected && selected.noAddon ? 0.45 : 1 }}>
            <div>
              <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{ADDON.name}</div>
              <div style={{ ...fontBody, color: MUTED, fontSize: 12 }}>{selected && selected.noAddon ? "Not available on Basic — pick One-Time or a coaching plan" : ADDON.note}</div>
            </div>
            <div style={{ ...fontMono, color: addonOn ? RED : PAPER, fontSize: 16, whiteSpace: "nowrap" }}>+${ADDON.price}/mo</div>
          </div>
          {addonOn && (
            <div className="mt-3">
              <Btn
                onClick={() => {
                  addBooking({ id: Date.now().toString(), name: profile.name?.trim() || "Client", date: new Date().toISOString() });
                  if (trainerCfg.calendar) window.open(trainerCfg.calendar, "_blank");
                  alert("You're on the schedule — your trainer has been notified for this week.");
                }}
                style={{ width: "100%", justifyContent: "center" }}
              >
                <CalendarDays size={14} /> Book this week's session
              </Btn>
              <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 8 }}>
                Booking puts you on your trainer's weekly schedule and opens the calendar to pick your time slot.
              </p>
            </div>
          )}
        </div>

        {/* payment */}
        {selected && (
          <div className="mt-5" style={{ borderTop: `1px solid ${LINE}`, paddingTop: 16 }}>
            <div className="flex items-baseline justify-between gap-3">
              <Eyebrow>Due now</Eyebrow>
              <div className="text-right">
                <div style={{ ...fontMono, color: PAPER, fontSize: 28 }}>${money(dueNow)}</div>
                <div style={{ ...fontBody, color: MUTED, fontSize: 11 }}>{selected.name} · {charge.label}{addonOn ? ` + $${ADDON.price} in-person (monthly)` : ""}</div>
              </div>
            </div>
            <div className="flex gap-3 mt-3 flex-wrap">
              <Btn onClick={payVenmo} style={{ flex: 1, justifyContent: "center", minWidth: 140 }}>Pay with Venmo</Btn>
              <Btn variant="ghost" onClick={payStripe} style={{ flex: 1, justifyContent: "center", minWidth: 140 }}><CreditCard size={14} /> Card (Stripe)</Btn>
            </div>
          </div>
        )}
        {onStart && (
          <div className="mt-5">
            <Btn variant="ghost" onClick={onStart}>Start in the app <ChevronRight size={14} /></Btn>
          </div>
        )}
      </Card>
    </div>
  );
}

/* ====================================================================== */
/* APP SHELL                                                              */
/* ====================================================================== */

/* ====================================================================== */
/* PUBLIC WEBSITE — what browser visitors see (the app opens from here;   */
/* launched from the home screen it goes straight into the app)           */
/* ====================================================================== */

/* Fill these in once and they show up everywhere on the site (apply form, payments, booking). */
const SITE_CONTACT = {
  phone: "",      // e.g. "8015551234" — applications & consult requests text this number
  email: "",      // used if no phone is set
  venmo: "",      // Venmo username (no @)
  stripe: "",     // a Stripe payment link
  calendar: "",   // booking link (Calendly etc.) for consultation calls
};
const CONSULT = { minutes: 45, price: 75 };
const SITE_COACH_PHOTO = "";   // e.g. "./assets/payton.jpg"
const SITE_RESULTS = [];       // { name, quote, photo } — add real client results here and the Results section appears

const COACHING_FAQ = [
  { q: "How are Standard and Pro different?", a: "Contact. On Standard you check in every 2 weeks, with a 15-minute call each time if you want one. On Pro you check in and have a call every week, your plan is updated weekly, and you get Payton's personal number with same-day replies. Both start with a plan written for you." },
  { q: "Is Standard still a custom plan?", a: "Yes. Payton writes your training and nutrition on both plans. Standard gets updated every 2 weeks and Pro gets updated every week." },
  { q: "Can I move up to Pro later?", a: "Anytime. Most people start where their schedule fits and move up when they want tighter accountability. Moving from Pro down to Standard is available after your 3-month minimum." },
  { q: "What happens at a check-in?", a: "On your assigned check-in day you fill out a short check-in in the app — weight, sleep, energy, wins and struggles, plus photos. Payton reviews it and adjusts your training and nutrition from there." },
  { q: "Is there a minimum commitment?", a: "Yes. Standard and Pro both have a 3-month minimum, because real change takes time. After that you continue month to month and can cancel anytime. Paying for 90 days up front covers the minimum. If you only want a single month, choose One-Time." },
  { q: "What does paying in full get me?", a: "A lower price. Pay for 90 days up front: Standard is $1,000 instead of $1,050 month to month, and Pro is $1,400 instead of $1,500. It also covers the 3-month minimum. Monthly plans can be cancelled anytime after the first 3 months." },
  { q: "What's the $4.99 Basic plan?", a: "The app on its own, with the AI as your coach. It builds your weekly split and meal plan, adjusts them when you ask, and answers your questions. There's no direct access to Payton and no community chat." },
  { q: "Which plan should I pick?", a: "Pick Standard if you train consistently and mostly need a better plan. Pick Pro if you've started and stopped before, or you're working toward a date. Not sure yet? Book a consultation call or try One-Time for a month." },
  { q: "How do I get started?", a: "Apply below. Payton reviews every application personally and reaches out to set up your plan and get you into the app." },
];

/* section heading in the site style: big Oswald, last words in red */
function SiteH2({ children, accent, center, as: Tag = "h2" }) {
  return (
    <Tag style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: "clamp(32px, 6vw, 54px)", lineHeight: 1.02, letterSpacing: "0.005em", margin: 0, textAlign: center ? "center" : "left" }} className="uppercase">
      {children}{accent && <> <span style={{ color: RED }}>{accent}</span></>}
    </Tag>
  );
}
const SiteKicker = ({ children, center }) => (
  <div style={{ ...fontBody, color: RED, fontSize: 12.5, fontWeight: 700, letterSpacing: "0.14em", marginBottom: 12, textAlign: center ? "center" : "left" }} className="uppercase">{children}</div>
);
const SiteLead = ({ children, center, style }) => (
  <p style={{ ...fontBody, color: MUTED, fontSize: "clamp(15px, 2.2vw, 17.5px)", lineHeight: 1.65, margin: center ? "14px auto 0" : "14px 0 0", maxWidth: 640, textAlign: center ? "center" : "left", ...style }}>{children}</p>
);
const SiteSection = ({ id, children, style }) => (
  <section id={id} style={{ borderTop: `1px solid ${LINE}`, padding: "clamp(64px, 10vw, 112px) 0", scrollMarginTop: 64, position: "relative", ...style }}>
    <div className="pd-rv" style={{ maxWidth: 1180, margin: "0 auto", padding: "0 20px", position: "relative", zIndex: 1 }}>{children}</div>
  </section>
);
/* scrolling red ticker band */
const SITE_TICKER = ["Online personal training", "Custom training", "Custom nutrition", "Daily accountability", "Hyrox conditioning", "AI coach 24/7", "Consistency beats complexity"];
function SiteMarquee() {
  const row = (dup) => SITE_TICKER.map((t, i) => <span key={`${dup}${i}`} className="pd-mq-item" aria-hidden={dup ? "true" : undefined}>{t}<b>✦</b></span>);
  return (
    <div className="pd-mq" role="marquee" aria-label={SITE_TICKER.join(", ")}>
      <div className="pd-mq-track">{row("")}{row("d")}</div>
    </div>
  );
}
const SiteBtn = ({ children, onClick, href, solid = true, style }) => {
  const s = { ...fontBody, fontWeight: 700, fontSize: 15, padding: "14px 24px", borderRadius: 999, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 8, textDecoration: "none",
    background: solid ? SATIN : "rgba(128,128,128,0.08)", color: solid ? "#fff" : PAPER, border: `1.5px solid ${solid ? RED : "rgba(128,128,128,0.45)"}`, ...style };
  const cls = `pd-btn ${solid ? "solid" : "ghost"}`;
  return href ? <a href={href} className={cls} style={s}>{children}</a> : <button onClick={onClick} className={cls} style={s}>{children}</button>;
};
const CheckLi = ({ children, muted }) => (
  <li className="flex items-start gap-3" style={{ ...fontBody, color: muted ? MUTED : PAPER, fontSize: 15, lineHeight: 1.5 }}>
    <Check size={16} color={RED} strokeWidth={3} style={{ marginTop: 3, flexShrink: 0 }} /> <span>{children}</span>
  </li>
);

/* phone frame around a real app screenshot */
const SHOT_V = 112;
const shotSrc = (shot, theme) => `./assets/shot-${shot}${theme === "dark" ? "-dark" : theme === "silver" ? "-silver" : ""}.jpg?v=${SHOT_V}`;
function PhoneShot({ shot, theme = "light", caption, tilt = 0, float }) {
  const cur = theme === "dark" || theme === "silver" ? theme : "light";
  return (
    <figure className={float ? `pd-float${float === "late" ? " late" : ""}` : undefined} style={{ margin: 0, textAlign: "center" }}>
      <div style={{ width: "100%", maxWidth: 290, margin: "0 auto", borderRadius: 38, padding: 9, background: "#000", border: "1.5px solid #2c2c31",
        boxShadow: "0 30px 60px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.04) inset", transform: tilt ? `rotate(${tilt}deg)` : undefined }}>
        <div style={{ position: "relative", borderRadius: 30, overflow: "hidden", aspectRatio: "390 / 780", background: "#0A0A0B" }}>
          {["light", "dark", "silver"].map((t) => (
            <img key={t} src={shotSrc(shot, t)} alt={t === cur ? (caption || "pdray / performance app") : ""} aria-hidden={t === cur ? undefined : "true"} loading="lazy"
              style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", objectPosition: "top", display: "block", opacity: t === cur ? 1 : 0, transition: "opacity .45s ease" }} />
          ))}
        </div>
      </div>
      {caption && <figcaption style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 22, marginTop: 18 }} className="uppercase">{caption}</figcaption>}
    </figure>
  );
}

/* free calories & macros calculator */
function MacroCalculator({ onOpenApp }) {
  const [f, setF] = useState({ sex: "male", age: "28", ft: "5", inch: "10", lb: "180", act: "1.55", goal: "lose" });
  const up = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const kg = (parseFloat(f.lb) || 0) * 0.4536;
  const cm = ((parseFloat(f.ft) || 0) * 12 + (parseFloat(f.inch) || 0)) * 2.54;
  const age = parseFloat(f.age) || 0;
  const ok = kg > 30 && cm > 120 && age >= 14;
  const bmr = 10 * kg + 6.25 * cm - 5 * age + (f.sex === "male" ? 5 : -161);
  const tdee = bmr * parseFloat(f.act);
  const cals = Math.round((f.goal === "lose" ? tdee * 0.8 : f.goal === "gain" ? tdee * 1.1 : tdee) / 10) * 10;
  const protein = Math.round((parseFloat(f.lb) || 0) * (f.goal === "gain" ? 0.9 : 1));
  const fat = Math.round((cals * 0.25) / 9);
  const carbs = Math.max(0, Math.round((cals - protein * 4 - fat * 9) / 4));
  const lab = { ...fontBody, color: MUTED, fontSize: 13, fontWeight: 600, display: "block", marginBottom: 6 };
  const sel = { ...inputStyle, fontSize: 15, padding: "11px 12px" };
  return (
    <div className="grid md:grid-cols-2 gap-6" style={{ marginTop: 40 }}>
      <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, padding: 22 }}>
        <div className="grid grid-cols-2 gap-4">
          <label><span style={lab}>Sex</span><select style={sel} value={f.sex} onChange={up("sex")}><option value="male">Male</option><option value="female">Female</option></select></label>
          <label><span style={lab}>Age</span><input style={sel} inputMode="numeric" value={f.age} onChange={up("age")} /></label>
          <label><span style={lab}>Height</span>
            <div className="flex gap-2"><input style={sel} inputMode="numeric" value={f.ft} onChange={up("ft")} aria-label="Feet" /><input style={sel} inputMode="numeric" value={f.inch} onChange={up("inch")} aria-label="Inches" /></div>
            <span style={{ ...fontBody, color: MUTED, fontSize: 11.5 }}>feet · inches</span>
          </label>
          <label><span style={lab}>Weight (lb)</span><input style={sel} inputMode="decimal" value={f.lb} onChange={up("lb")} /></label>
        </div>
        <label style={{ display: "block", marginTop: 16 }}><span style={lab}>Activity</span>
          <select style={sel} value={f.act} onChange={up("act")}>
            <option value="1.2">Mostly sitting, little exercise</option>
            <option value="1.375">Light — training 1–3 days a week</option>
            <option value="1.55">Moderate — training 3–5 days a week</option>
            <option value="1.725">Very active — training 6–7 days a week</option>
            <option value="1.9">Athlete / physical job + training</option>
          </select>
        </label>
        <div style={{ marginTop: 16 }}><span style={lab}>Goal</span>
          <div className="grid grid-cols-3 gap-2">
            {[["lose", "Lose fat"], ["maintain", "Maintain"], ["gain", "Build muscle"]].map(([v, t]) => (
              <button key={v} onClick={() => setF({ ...f, goal: v })}
                style={{ ...fontBody, fontWeight: 700, fontSize: 13.5, padding: "11px 6px", borderRadius: 10, cursor: "pointer", border: `1.5px solid ${f.goal === v ? RED : LINE}`, background: f.goal === v ? SATIN : "transparent", color: f.goal === v ? "#fff" : PAPER }}>{t}</button>
            ))}
          </div>
        </div>
      </div>
      <div style={{ background: SURFACE, border: `1px solid ${RED}`, borderRadius: 18, padding: 22, display: "flex", flexDirection: "column" }}>
        <div style={{ ...fontBody, color: MUTED, fontSize: 13, fontWeight: 700, letterSpacing: "0.12em" }} className="uppercase">Your daily target</div>
        <div style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 64, lineHeight: 1, marginTop: 10 }}>{ok ? cals.toLocaleString() : "—"}<span style={{ fontSize: 22, color: MUTED, marginLeft: 8 }}>calories</span></div>
        <div className="grid grid-cols-3 gap-3" style={{ marginTop: 22 }}>
          {[["Protein", protein], ["Carbs", carbs], ["Fat", fat]].map(([t, g]) => (
            <div key={t} style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, padding: "14px 10px", textAlign: "center" }}>
              <div style={{ ...fontDisplay, fontWeight: 700, color: RED, fontSize: 30, lineHeight: 1 }}>{ok ? g : "—"}<span style={{ fontSize: 15 }}>g</span></div>
              <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600, marginTop: 6 }}>{t}</div>
            </div>
          ))}
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13, lineHeight: 1.6, marginTop: 18 }}>
          A starting point, not a prescription — protein around 1 g per pound, fats about a quarter of your calories, and the rest carbs. Track for two weeks and adjust from the trend.
        </p>
        <div style={{ marginTop: "auto", paddingTop: 10 }}>
          <SiteBtn onClick={() => onOpenApp("fuel")}>Build my full meal plan <ChevronRight size={16} /></SiteBtn>
        </div>
      </div>
    </div>
  );
}

/* coaching application — sent straight to Payton */
function ApplyForm({ initialPlan }) {
  const [a, setA] = useState({ name: "", contact: "", plan: initialPlan || "Not sure yet", goal: "Lose fat", days: "4", note: "" });
  const [msg, setMsg] = useState("");
  useEffect(() => { if (initialPlan) setA((x) => ({ ...x, plan: initialPlan })); }, [initialPlan]);
  const up = (k) => (e) => setA({ ...a, [k]: e.target.value });
  const lab = { ...fontBody, color: PAPER, fontSize: 14, fontWeight: 600, display: "block", marginBottom: 7 };
  const box = { ...inputStyle, fontSize: 15, padding: "12px 13px" };
  const send = async () => {
    if (!a.name.trim() || !a.contact.trim()) { setMsg("Add your name and a phone number or email so Payton can reach you."); return; }
    const body = `PDray Performance coaching application\nName: ${a.name}\nContact: ${a.contact}\nPlan: ${a.plan}\nGoal: ${a.goal}\nCan train: ${a.days} days/week\n${a.note.trim() ? `About me: ${a.note.trim()}` : ""}`.trim();
    if (SITE_CONTACT.phone) { window.location.href = `sms:${SITE_CONTACT.phone.replace(/[^+\d]/g, "")}&body=${encodeURIComponent(body)}`; setMsg("Your text is ready — hit send and Payton will reach out."); return; }
    if (SITE_CONTACT.email) { window.location.href = `mailto:${SITE_CONTACT.email}?subject=${encodeURIComponent("Coaching application — " + a.name)}&body=${encodeURIComponent(body)}`; setMsg("Your email is ready — hit send and Payton will reach out."); return; }
    try { await navigator.clipboard.writeText(body); } catch (e) {}
    setMsg("Application copied — send it to Payton by text or DM and he'll reach out.");
  };
  return (
    <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 20, padding: "clamp(20px, 4vw, 34px)", maxWidth: 760, margin: "40px auto 0", boxShadow: "0 0 80px rgba(232,64,47,0.10)" }}>
      <div className="grid md:grid-cols-2 gap-5">
        <label><span style={lab}>Your name</span><input style={box} value={a.name} onChange={up("name")} placeholder="First and last name" /></label>
        <label><span style={lab}>Phone or email</span><input style={box} value={a.contact} onChange={up("contact")} placeholder="How Payton can reach you" /></label>
        <label><span style={lab}>Which coaching are you applying for?</span>
          <select style={box} value={a.plan} onChange={up("plan")}>
            {["Standard Coaching", "Pro Coaching", "One-Time (1 month)", "Not sure yet"].map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label><span style={lab}>Main goal</span>
          <select style={box} value={a.goal} onChange={up("goal")}>
            {["Lose fat", "Build muscle", "Recomposition", "Hyrox / endurance", "General health & strength"].map((x) => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label><span style={lab}>Days a week you can train</span>
          <select style={box} value={a.days} onChange={up("days")}>{["2", "3", "4", "5", "6", "7"].map((x) => <option key={x}>{x}</option>)}</select>
        </label>
        <label className="md:col-span-2"><span style={lab}>Anything Payton should know? <span style={{ color: MUTED, fontWeight: 400 }}>(optional)</span></span>
          <textarea style={{ ...box, minHeight: 92, resize: "vertical" }} value={a.note} onChange={up("note")} placeholder="Injuries, schedule, what you've tried before…" />
        </label>
      </div>
      <SiteBtn onClick={send} style={{ width: "100%", marginTop: 22, fontSize: 16, padding: "16px 22px" }}>Send my application <ArrowUpRight size={18} /></SiteBtn>
      {msg && <p style={{ ...fontBody, color: PAPER, fontSize: 14, textAlign: "center", marginTop: 14, marginBottom: 0 }}>{msg}</p>}
    </div>
  );
}

function ThemeSwatch({ theme, setTheme }) {
  const order = ["light", "dark", "silver"];
  const names = { light: "Coral satin", dark: "Black satin", silver: "Silver satin" };
  const cur = order.includes(theme) ? theme : "light";
  const next = order[(order.indexOf(cur) + 1) % order.length];
  return (
    <button onClick={() => setTheme(next)} title={`Theme: ${names[cur]} — tap for ${names[next]}`} aria-label={`Theme: ${names[cur]}. Switch to ${names[next]}`}
      style={{ background: "transparent", border: `1px solid ${LINE}`, borderRadius: 99, padding: 5, cursor: "pointer", display: "flex", alignItems: "center", flexShrink: 0 }}>
      <span className="pd-swatch" data-t={cur} />
    </button>
  );
}

function MarketingSite({ onOpenApp, signedIn, theme, setTheme }) {
  const [applyPlan, setApplyPlan] = useState("");
  const [openFaq, setOpenFaq] = useState(0);
  const std = PLANS.find((p) => p.id === "standard"), pro = PLANS.find((p) => p.id === "pro");
  const one = PLANS.find((p) => p.id === "onetime"), basic = PLANS.find((p) => p.id === "basic");
  const go = (id) => { const el = document.getElementById(id); if (el) el.scrollIntoView({ behavior: "smooth" }); };
  const apply = (plan) => { setApplyPlan(plan || ""); go("apply"); };
  useEffect(() => { document.documentElement.style.scrollBehavior = "smooth"; return () => { document.documentElement.style.scrollBehavior = ""; }; }, []);
  /* sections ease up into view as you scroll */
  useEffect(() => {
    if (REDUCED || !window.IntersectionObserver) return;
    const root = document.documentElement;
    root.classList.add("pd-rv-on");
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }),
      { threshold: 0.08, rootMargin: "0px 0px -6% 0px" });
    document.querySelectorAll(".pd-rv").forEach((el) => {
      if (el.getBoundingClientRect().top < window.innerHeight * 0.92) el.classList.add("in"); else io.observe(el);
    });
    return () => { io.disconnect(); root.classList.remove("pd-rv-on"); };
  }, []);

  const tierCard = (p, { label, badge, desc, best, include, cta }) => (
    <div className={badge ? "pd-lift pd-glow" : "pd-lift"} style={{ background: SURFACE, border: `1px solid ${badge ? RED : LINE}`, borderRadius: 22, padding: "clamp(22px, 3.5vw, 34px)", display: "flex", flexDirection: "column" }}>
      <div className="flex items-start justify-between gap-3">
        <div style={{ ...fontBody, color: RED, fontSize: 12.5, fontWeight: 700, letterSpacing: "0.1em" }} className="uppercase">{label}</div>
        {badge && <span style={{ ...fontBody, color: RED, fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", border: `1px solid ${RED}`, borderRadius: 8, padding: "4px 10px", background: "rgba(232,64,47,0.10)", whiteSpace: "nowrap" }} className="uppercase">{badge}</span>}
      </div>
      <h3 style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: "clamp(30px, 4.5vw, 40px)", lineHeight: 1.05, margin: "18px 0 0" }} className="uppercase">{p.name}</h3>
      <div className="flex items-baseline gap-2 flex-wrap" style={{ marginTop: 14 }}>
        <span style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 40, lineHeight: 1 }}>${money(p.monthly)}</span>
        <span style={{ ...fontBody, color: MUTED, fontSize: 15 }}>/month</span>
        <span style={{ ...fontBody, color: PAPER, fontSize: 14, fontWeight: 600, marginLeft: 6 }}>or ${money(p.pifTotal)} for {PIF_LABEL} paid in full</span>
      </div>
      <div style={{ ...fontBody, color: MUTED, fontSize: 14, marginTop: 6 }}>3-month minimum, then month to month</div>
      <p style={{ ...fontBody, color: MUTED, fontSize: 15.5, lineHeight: 1.65, marginTop: 14 }}>{desc}</p>
      <h4 style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 18, margin: "18px 0 12px" }} className="uppercase">What you get</h4>
      <ul className="space-y-3" style={{ margin: 0, padding: 0, listStyle: "none" }}>{include.map((x) => <CheckLi key={x}>{x}</CheckLi>)}</ul>
      <div style={{ borderTop: `1px solid ${LINE}`, marginTop: 22, paddingTop: 18 }}>
        <h4 style={{ ...fontDisplay, fontWeight: 700, color: RED, fontSize: 16, margin: 0 }} className="uppercase">Good fit if</h4>
        <p style={{ ...fontBody, color: MUTED, fontSize: 14.5, lineHeight: 1.6, margin: "8px 0 0" }}>{best}</p>
      </div>
      <div style={{ marginTop: "auto", paddingTop: 24 }}>
        <SiteBtn solid={false} onClick={() => apply(p.name)} style={{ width: "100%", letterSpacing: "0.04em" }}>{cta} <ArrowUpRight size={17} /></SiteBtn>
      </div>
    </div>
  );

  const yes = <span className="inline-flex items-center gap-1" style={{ color: PAPER, fontWeight: 600 }}><Check size={15} color={RED} strokeWidth={3} /> Included</span>;
  const no = <span style={{ color: MUTED }}>Not included</span>;
  const diffRows = [
    ["Custom lifting program", yes, yes, yes, "AI-built"],
    ["Custom nutrition plan", yes, yes, yes, "AI-built"],
    ["Check-ins", "Weekly", "Every 2 weeks", "Weekly", no],
    ["15-minute calls", no, "Optional, every 2 weeks", "Weekly", no],
    ["Plan updates", "Once", "Every 2 weeks", "Every week", "Anytime with AI"],
    ["Messaging", "24–48 hrs", "24–48 hrs", "Payton's number, same day", no],
    ["Community chat", yes, yes, yes, no],
    ["In-person sessions", "Add-on", "Add-on", "Priority booking", no],
    ["Minimum", "1 month", "3 months", "3 months", "None"],
    ["Price", "$500 · 1 month", "$350/mo · $1,000 / 90 days", "$500/mo · $1,400 / 90 days", "$4.99 once"],
  ];
  const navLink = { ...fontBody, color: PAPER, fontSize: 14.5, fontWeight: 500, background: "none", border: "none", cursor: "pointer", padding: "6px 2px" };

  return (
    <div style={{ color: PAPER, minHeight: "100vh", position: "relative", zIndex: 1 }}>
      {/* nav */}
      <header style={{ position: "sticky", top: 0, zIndex: 60, background: "var(--ink-glass)", backdropFilter: "blur(10px)", WebkitBackdropFilter: "blur(10px)", borderBottom: `1px solid ${LINE}`, paddingTop: "env(safe-area-inset-top)" }}>
        <div className="flex items-center justify-between gap-3" style={{ maxWidth: 1180, margin: "0 auto", padding: "12px 20px" }}>
          <button onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} aria-label="pdray / performance — top of page" className="flex items-baseline gap-2" style={{ background: "none", border: "none", cursor: "pointer", padding: 0 }}>
            <span style={{ ...fontDisplay, fontStyle: "italic", color: PAPER, fontSize: 24, fontWeight: 500, textTransform: "lowercase" }}>pdray</span>
            <span style={{ color: RED, fontWeight: 700, fontSize: 20, transform: "skewX(-12deg)", display: "inline-block" }} aria-hidden="true">/</span>
            <span style={{ ...fontDisplay, color: PAPER, fontSize: 17, fontWeight: 500, letterSpacing: "0.16em" }} className="hidden sm:inline">PERFORMANCE</span>
          </button>
          <nav className="hidden md:flex items-center gap-7" aria-label="Site">
            <button style={navLink} onClick={() => go("whats-included")}>Plans</button>
            <button style={navLink} onClick={() => go("app-preview")}>The App</button>
            {SITE_RESULTS.length > 0 && <button style={navLink} onClick={() => go("results")}>Results</button>}
            <button style={navLink} onClick={() => go("about")}>About</button>
            <button style={navLink} onClick={() => go("apply")}>Contact</button>
          </nav>
          <div className="flex items-center gap-2">
            {setTheme && <ThemeSwatch theme={theme} setTheme={setTheme} />}
            <button onClick={() => onOpenApp()} className="flex items-center gap-1" style={{ ...fontBody, fontWeight: 700, fontSize: 14, color: PAPER, background: "transparent", border: `1.5px solid ${LINE}`, borderRadius: 10, padding: "9px 13px", cursor: "pointer" }}>
              <Smartphone size={15} /> Go to app
            </button>
            <button onClick={() => apply("")} style={{ ...fontBody, fontWeight: 700, fontSize: 14, color: "#fff", background: SATIN, border: "none", borderRadius: 10, padding: "10px 14px", cursor: "pointer" }}>
              Apply<span className="hidden sm:inline"> for Coaching</span>
            </button>
          </div>
        </div>
      </header>

      {/* hero */}
      <section style={{ padding: "clamp(48px, 9vw, 110px) 0 clamp(56px, 9vw, 110px)", position: "relative", overflow: "hidden" }}>
        <div className="grid md:grid-cols-2 gap-12 items-center" style={{ maxWidth: 1180, margin: "0 auto", padding: "0 20px", position: "relative", zIndex: 1 }}>
          <div className="pd-hero-in">
            <div style={{ ...fontBody, color: PAPER, fontSize: 12, fontWeight: 700, letterSpacing: "0.16em", marginBottom: 18, display: "inline-flex", alignItems: "center", gap: 8,
              border: "1px solid rgba(232,64,47,0.55)", background: "rgba(232,64,47,0.12)", borderRadius: 999, padding: "7px 14px" }} className="uppercase">
              <span style={{ width: 7, height: 7, borderRadius: 99, background: SATIN, boxShadow: "0 0 0 3px rgba(232,64,47,0.25)" }} /> Personal training with Payton Dray
            </div>
            <h1 style={{ ...fontDisplay, fontWeight: 700, fontSize: "clamp(40px, 10.5vw, 80px)", lineHeight: 0.95, margin: 0, color: PAPER }} className="uppercase">
              Train harder.<br />Eat smarter.<br /><span style={{ color: RED }}>Stay accountable.</span>
            </h1>
            <div style={{ ...fontDisplay, fontWeight: 600, color: RED, fontSize: "clamp(20px, 3vw, 26px)", marginTop: 14 }}>Consistency beats complexity.</div>
            <SiteLead>I write your training and nutrition around the week you actually have, then check in to make sure it's working. The app tracks your lifts, meals and habits in between.</SiteLead>
            <div className="flex flex-wrap gap-3" style={{ marginTop: 28 }}>
              <SiteBtn onClick={() => go("whats-included")}>See the Plans</SiteBtn>
              <SiteBtn solid={false} onClick={() => go("difference")}>Compare Them</SiteBtn>
            </div>
            <div className="flex flex-wrap gap-3" style={{ marginTop: 12 }}>
              <SiteBtn solid={false} onClick={() => go("macros")} style={{ border: "none", background: "transparent", padding: "12px 4px" }}><Calculator size={16} color={RED} /> Get Your Free Macros →</SiteBtn>
              <SiteBtn solid={false} onClick={() => go("consultation")} style={{ border: "none", background: "transparent", padding: "12px 4px" }}><CalendarDays size={16} color={RED} /> Book a 45-Minute Call</SiteBtn>
            </div>
          </div>
          <div className="flex justify-center gap-5 items-end">
            <div style={{ width: "min(290px, 72vw)" }}><PhoneShot shot="train" theme={theme} float /></div>
            <div className="hidden lg:block" style={{ width: 220, marginBottom: -30 }}><PhoneShot shot="track" theme={theme} tilt={4} float="late" /></div>
          </div>
        </div>
      </section>
      <SiteMarquee />

      {/* coaching levels */}
      <SiteSection id="whats-included">
        <SiteH2 center accent="plan">Pick your</SiteH2>
        <SiteLead center>You get the same coach and a custom plan either way. What changes is how often we talk and how fast I adjust things.</SiteLead>
        <div className="grid md:grid-cols-2 gap-6 pd-stg" style={{ marginTop: 48 }}>
          {tierCard(std, {
            label: "Every 2 weeks",
            desc: "A lifting and nutrition plan written for your body, your gym and your schedule. You run it, and every two weeks we look at your numbers and photos and change what needs changing.",
            include: ["Lifting program written for your goal and your gym", "Daily calorie and macro targets", "Meals built from foods you already like", "Check-in every 2 weeks on your assigned day", "Optional 15-minute call every 2 weeks, if you want one", "Plan updated after every check-in", "Messages answered within 24–48 hours", "Full app and community chat"],
            best: "You'll get yourself to the gym. You want the right plan and a coach keeping it on track.",
            cta: "Apply for Standard",
          })}
          {tierCard(pro, {
            label: "Every week", badge: "Closest coaching",
            desc: "This is the closest I work with anyone. We talk every week, I watch your lifts, and your plan moves as fast as your body does.",
            include: ["Everything in Standard, plus:", "Weekly check-in on your assigned day", "15-minute call with me every week", "Program & nutrition updated every week", "My personal number for texts, with same-day replies", "Form feedback on your lifting videos", "First pick of in-person times"],
            best: "You have a date, a goal weight or a look in mind, and you want someone on it with you every week.",
            cta: "Apply for Pro",
          })}
        </div>
        <div className="grid md:grid-cols-2 gap-6 pd-stg" style={{ marginTop: 24 }}>
          {[[one, "Try one month", "A month working directly with Payton — a personalized program and nutrition plan, weekly check-ins, messaging, and community chat. Doesn't renew.", "Apply for One-Time", () => apply(one.name + " (1 month)")],
            [basic, "Just the app", "The full app with the AI as your coach. It builds your split and meal plan and answers your questions. No direct access to Payton and no community chat.", "Get the app — $4.99", () => onOpenApp("pricing")]].map(([p, k, d, cta, fn]) => (
            <div key={p.id} className="pd-lift" style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 22, padding: "clamp(20px, 3vw, 28px)" }}>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div style={{ ...fontBody, color: RED, fontSize: 12.5, fontWeight: 700, letterSpacing: "0.1em" }} className="uppercase">{k}</div>
                  <h3 style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 30, margin: "8px 0 0" }} className="uppercase">{p.name}</h3>
                </div>
                <div style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 34, whiteSpace: "nowrap" }}>${money(p.price)}</div>
              </div>
              <p style={{ ...fontBody, color: MUTED, fontSize: 15, lineHeight: 1.6, margin: "10px 0 18px" }}>{d}</p>
              <SiteBtn solid={false} onClick={fn}>{cta} <ArrowUpRight size={16} /></SiteBtn>
            </div>
          ))}
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 14.5, textAlign: "center", marginTop: 22 }}>
          Add weekly in-person training to One-Time or any coaching plan for ${ADDON.price}/month.
        </p>
      </SiteSection>

      {/* difference table */}
      <SiteSection id="difference">
        <SiteH2 center accent="side by side">Plans</SiteH2>
        <SiteLead center>Everything that changes from one plan to the next.</SiteLead>
        <div style={{ overflowX: "auto", marginTop: 40, WebkitOverflowScrolling: "touch", background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, padding: "4px 10px" }}>
          <table style={{ width: "100%", minWidth: 680, borderCollapse: "collapse", ...fontBody, fontSize: 15 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${LINE}` }}>
                <th style={{ textAlign: "left", color: MUTED, fontWeight: 600, padding: "16px 12px" }}>What you get</th>
                {["One-Time", "Standard", "Pro", "Basic app"].map((h) => (
                  <th key={h} style={{ color: h === "Pro" ? RED : PAPER, fontWeight: 700, padding: "16px 12px", background: h === "Pro" ? "rgba(232,64,47,0.07)" : "transparent" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {diffRows.map(([lab, ...vals]) => (
                <tr key={lab} style={{ borderBottom: `1px solid ${LINE}` }}>
                  <td style={{ color: MUTED, padding: "16px 12px", fontWeight: 500 }}>{lab}</td>
                  {vals.map((v, i) => (
                    <td key={i} style={{ textAlign: "center", color: PAPER, padding: "16px 10px", fontWeight: 500, background: i === 2 ? "rgba(232,64,47,0.07)" : "transparent" }}>{v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SiteSection>

      {/* coaching FAQ */}
      <SiteSection id="faq">
        <SiteH2 center accent="questions">Common</SiteH2>
        <div style={{ maxWidth: 820, margin: "36px auto 0", background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, padding: "4px 22px" }}>
          {COACHING_FAQ.map((f, i) => (
            <div key={f.q} style={{ borderTop: `1px solid ${LINE}`, borderBottom: i === COACHING_FAQ.length - 1 ? `1px solid ${LINE}` : "none" }}>
              <button onClick={() => setOpenFaq(openFaq === i ? -1 : i)} aria-expanded={openFaq === i} className="flex items-center justify-between gap-4 w-full"
                style={{ background: "none", border: "none", cursor: "pointer", padding: "20px 0", textAlign: "left" }}>
                <span style={{ ...fontDisplay, fontWeight: 600, color: PAPER, fontSize: 19, lineHeight: 1.3 }}>{f.q}</span>
                <ChevronDown size={20} color={RED} style={{ flexShrink: 0, transform: openFaq === i ? "rotate(180deg)" : "none", transition: "transform .2s" }} />
              </button>
              {openFaq === i && <p style={{ ...fontBody, color: MUTED, fontSize: 15.5, lineHeight: 1.7, margin: "0 0 20px" }}>{f.a}</p>}
            </div>
          ))}
        </div>
      </SiteSection>

      {/* inside the app */}
      <SiteSection id="app-preview">
        <SiteH2 center accent="the app">Inside</SiteH2>
        <SiteLead center>Log your lifts, check off your meals, send your check-in and message me without switching apps.</SiteLead>
        <div className="flex items-center gap-4" style={{ maxWidth: 420, margin: "32px auto 0", background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, padding: 14 }}>
          <img src="./icon-192.png?v=9" alt="" style={{ width: 72, height: 72, borderRadius: 16, flexShrink: 0 }} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ ...fontBody, color: PAPER, fontSize: 18, fontWeight: 700 }}>pdray / performance</div>
            <div style={{ ...fontBody, color: MUTED, fontSize: 14 }}>Health & Fitness</div>
          </div>
          <button onClick={() => onOpenApp()} style={{ ...fontBody, fontWeight: 700, fontSize: 15, color: "#fff", background: SATIN, border: "none", borderRadius: 99, padding: "9px 20px", cursor: "pointer" }}>Open</button>
        </div>
        <div className="grid md:grid-cols-3 gap-10 pd-stg" style={{ marginTop: 48 }}>
          <PhoneShot shot="train" theme={theme} caption="Your training" />
          <PhoneShot shot="fuel" theme={theme} caption="Your nutrition" />
          <PhoneShot shot="track" theme={theme} caption="Your accountability" />
        </div>
        <div className="grid md:grid-cols-3 gap-4 pd-stg" style={{ marginTop: 48 }}>
          {[[Smartphone, "Put it on your phone", "On iPhone, open this site in Safari, tap Share, then “Add to Home Screen.” It opens full-screen like any other app."],
            [Sparkles, "AI coach built in", "Talk through a split, build a meal plan, or ask a question any time — and log up to 7 days late."],
            [MessageCircle, "Coach in your pocket", "Daily check-off, weekly check-ins, and one tap to text your coach your day."]].map(([I, t, d]) => (
            <div key={t} className="pd-lift" style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, padding: 20 }}>
              <I size={22} color={RED} />
              <div style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 20, marginTop: 10 }} className="uppercase">{t}</div>
              <p style={{ ...fontBody, color: MUTED, fontSize: 14.5, lineHeight: 1.6, margin: "6px 0 0" }}>{d}</p>
            </div>
          ))}
        </div>
      </SiteSection>

      {/* meet Payton */}
      <SiteSection id="about">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          <div style={{ borderRadius: 22, overflow: "hidden", border: `1px solid ${LINE}`, aspectRatio: "4 / 5", maxHeight: 620, background: `radial-gradient(ellipse at 50% 30%, rgba(232,64,47,0.25), transparent 65%), ${SURFACE}`, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {SITE_COACH_PHOTO
              ? <img src={SITE_COACH_PHOTO} alt="Payton Dray" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
              : <div className="flex items-baseline gap-3">
                  <span style={{ ...fontDisplay, fontStyle: "italic", color: PAPER, fontSize: 120, fontWeight: 500 }}>pdray</span>
                  <span style={{ color: RED, fontWeight: 700, fontSize: 96, transform: "skewX(-12deg)", display: "inline-block" }}>/</span>
                </div>}
          </div>
          <div>
            <SiteKicker>Your coach</SiteKicker>
            <SiteH2 accent="Payton">Meet</SiteH2>
            <p style={{ ...fontBody, color: PAPER, fontSize: 17, lineHeight: 1.7, marginTop: 18 }}>
              I'm Payton Dray, a personal trainer and the founder of PDray Performance.
            </p>
            <p style={{ ...fontBody, color: MUTED, fontSize: 16, lineHeight: 1.7, marginTop: 12 }}>
              A good physique comes from a few things done well for a long time. I built PDray Performance around those things: training that fits the week you actually have, food you like, and a coach who notices when you go quiet.
            </p>
            <p style={{ ...fontBody, color: PAPER, fontSize: 16, fontWeight: 700, marginTop: 18 }}>What every plan is built around:</p>
            <ul className="space-y-3" style={{ margin: "12px 0 0", padding: 0, listStyle: "none" }}>
              {["Lifting that gets heavier over time", "Enough protein, from food you like", "Conditioning matched to your goal, from daily steps to Hyrox", "Someone checking that you did it"].map((x) => <CheckLi key={x}>{x}</CheckLi>)}
            </ul>
            <p style={{ ...fontBody, color: MUTED, fontSize: 16, lineHeight: 1.7, marginTop: 18 }}>Build the physique you want, then keep it.</p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 pd-stg" style={{ marginTop: 64, textAlign: "center" }}>
          {[["1:1", "Coached by Payton"], ["100%", "Written for you"], ["24/7", "AI coach in the app"]].map(([n, l]) => (
            <div key={l}>
              <div style={{ ...fontDisplay, fontWeight: 700, color: RED, fontSize: "clamp(40px, 7vw, 64px)", lineHeight: 1 }}>{n === "100%" ? <><CountUp to={100} dur={1400} lazy />%</> : n}</div>
              <div style={{ ...fontBody, color: PAPER, fontSize: "clamp(11px, 1.8vw, 14px)", fontWeight: 600, letterSpacing: "0.1em", marginTop: 8 }} className="uppercase">{l}</div>
            </div>
          ))}
        </div>
      </SiteSection>

      {/* results — appears once real client results are added */}
      {SITE_RESULTS.length > 0 && (
        <SiteSection id="results">
          <SiteH2 center accent="results">Client</SiteH2>
          <div className="grid md:grid-cols-3 gap-6" style={{ marginTop: 40 }}>
            {SITE_RESULTS.map((r) => (
              <figure key={r.name} style={{ margin: 0, background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 18, overflow: "hidden" }}>
                {r.photo && <img src={r.photo} alt={`${r.name} results`} style={{ width: "100%", display: "block" }} />}
                <figcaption style={{ padding: 18 }}>
                  <p style={{ ...fontBody, color: PAPER, fontSize: 15, lineHeight: 1.6, margin: 0 }}>“{r.quote}”</p>
                  <div style={{ ...fontDisplay, fontWeight: 700, color: RED, fontSize: 16, marginTop: 10 }} className="uppercase">{r.name}</div>
                </figcaption>
              </figure>
            ))}
          </div>
        </SiteSection>
      )}

      {/* consultation */}
      <SiteSection id="consultation">
        <div className="grid md:grid-cols-2 gap-10 items-center">
          <div>
            <SiteKicker>One-time video call</SiteKicker>
            <SiteH2 accent={`${CONSULT.minutes} minutes`}>Ask me anything —</SiteH2>
            <SiteLead>Stuck at the same weight, or not sure your split makes sense? Bring it. We'll work through it on video, and you'll leave knowing what to do next.</SiteLead>
            <ul className="space-y-3" style={{ margin: "22px 0 0", padding: 0, listStyle: "none" }}>
              {["A plateau you can't break", "A review of your current split", "Setting calories for a cut or a bulk", "Whether coaching makes sense for you"].map((x) => <CheckLi key={x}>{x}</CheckLi>)}
            </ul>
          </div>
          <div style={{ background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 20, padding: 28, boxShadow: "0 0 70px rgba(232,64,47,0.10)" }}>
            <div style={{ width: 52, height: 52, borderRadius: 99, background: "rgba(232,64,47,0.15)", display: "flex", alignItems: "center", justifyContent: "center" }}><CalendarDays size={24} color={RED} /></div>
            <h3 style={{ ...fontDisplay, fontWeight: 700, color: PAPER, fontSize: 32, margin: "18px 0 4px" }} className="uppercase">Consultation call</h3>
            <p style={{ ...fontBody, color: MUTED, fontSize: 15, margin: 0 }}>{CONSULT.minutes} minutes, one-on-one with Payton over video call.</p>
            <div className="flex items-center justify-between" style={{ borderTop: `1px solid ${LINE}`, marginTop: 20, paddingTop: 16 }}>
              <span style={{ ...fontBody, color: MUTED, fontSize: 15 }}>Price</span>
              <span style={{ ...fontDisplay, fontWeight: 700, color: RED, fontSize: 34 }}>${CONSULT.price}</span>
            </div>
            <SiteBtn onClick={() => { if (SITE_CONTACT.calendar) window.open(SITE_CONTACT.calendar, "_blank"); else apply("Consultation call"); }} style={{ width: "100%", marginTop: 18 }}>
              <CalendarDays size={17} /> Book the Call
            </SiteBtn>
          </div>
        </div>
      </SiteSection>

      {/* calories & macros */}
      <SiteSection id="macros">
        <SiteKicker center>Free tool</SiteKicker>
        <SiteH2 center accent="calories & macros">Find your</SiteH2>
        <SiteLead center>Plug in your numbers for a solid starting target. The app turns it into a full meal plan built around foods you like.</SiteLead>
        <MacroCalculator onOpenApp={onOpenApp} />
      </SiteSection>

      {/* apply */}
      <SiteSection id="apply">
        <SiteH2 center accent="build it">Let's</SiteH2>
        <SiteLead center>Tell me where you are now and where you want to be. I read every application myself and reach out personally.</SiteLead>
        <ApplyForm initialPlan={applyPlan} />
      </SiteSection>

      <footer style={{ borderTop: `1px solid ${LINE}`, padding: "28px 20px", textAlign: "center" }}>
        <div className="flex flex-wrap justify-center gap-6" style={{ marginBottom: 14 }}>
          {[["Plans", () => go("whats-included")], ["The App", () => onOpenApp()], ["Training FAQ", () => onOpenApp("faq")], ["Apply", () => go("apply")]].map(([t, fn]) => (
            <button key={t} onClick={fn} style={{ ...fontBody, color: PAPER, fontSize: 14, fontWeight: 500, background: "none", border: "none", cursor: "pointer" }}>{t}</button>
          ))}
        </div>
        <p style={{ ...fontBody, color: MUTED, fontSize: 13.5, margin: 0 }}>© {new Date().getFullYear()} pdray / performance by Payton Dray. All rights reserved.</p>
      </footer>
    </div>
  );
}


/* browser visitors land on the website; the home-screen app (and signed-in users) go straight to the app */
/* computer → the website (until you choose "Open app");
   phone / home-screen app → the app itself (login screen with the app preview until signed in) */
const IS_PHONE = (() => {
  try {
    if ((window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone) return true;
    if (/iPhone|iPod|Android.+Mobile|Mobile.+Firefox/i.test(navigator.userAgent)) return true;
    return !!(window.matchMedia && matchMedia("(max-width: 767px) and (pointer: coarse)").matches);
  } catch (e) { return false; }
})();
const siteFromUrl = () => {
  try {
    const q = new URLSearchParams(location.search);
    if (q.has("site")) return true;
    if (q.has("app") || q.has("client")) return false;
    if (window.storage) return false;
    return true;
  } catch (e) { return false; }
};
/* move between website and app with real browser history, so Back always works */
const pushRoute = (toSite) => {
  try {
    const u = new URL(location.href);
    u.searchParams.delete("site"); u.searchParams.delete("app");
    if (!toSite) u.searchParams.set("app", "");
    const href = u.pathname + u.search.replace(/=(&|$)/g, "$1") + u.hash;
    if (href !== location.pathname + location.search + location.hash) history.pushState({ pdSite: toSite }, "", href);
  } catch (e) {}
};

export default function App() {
  const [showSite, setShowSiteState] = useState(siteFromUrl);
  const setShowSite = (v) => { pushRoute(v); setShowSiteState(v); try { window.scrollTo(0, 0); } catch (e) {} };
  useEffect(() => {
    const onPop = () => setShowSiteState(siteFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const [tab, setTab] = useState("profile");
  const [page, setPage] = useState("home");
  const [loaded, setLoaded] = useState(false);

  const [profile, setProfileState] = useState({ name: "", age: "", heightIn: "", weightLb: "", goal: "", addon: false, aiPlatform: "chatgpt" });
  const [plan, setPlanState] = useState(null);
  const [dietPrefs, setDietPrefsState] = useState({ dietGoal: "Fat loss (cut)", mealsPerDay: "4", likes: "", dislikes: "", allergies: [], schedule: "" });
  const [dietPlan, setDietPlanState] = useState("");
  const [commitments, setCommitmentsState] = useState([]);
  const [videos, setVideosState] = useState([]);
  const [customSplit, setCustomSplitState] = useState(null);
  const [progress, setProgressState] = useState([]);
  const [posts, setPostsState] = useState([]);
  const [bookings, setBookingsState] = useState([]);
  const [trainerCfg, setTrainerCfgState] = useState({ venmo: SITE_CONTACT.venmo, stripe: SITE_CONTACT.stripe, pin: "4343", calendar: SITE_CONTACT.calendar, phone: SITE_CONTACT.phone });
  const [trainerMode, setTrainerMode] = useState(false);
  const [showTrainerPanel, setShowTrainerPanel] = useState(false);
  const [showCoach, setShowCoach] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [theme, setThemeState] = useState("light");
  useEffect(() => {
    try {
      const c = theme === "silver" ? "#DCDCDF" : theme === "dark" ? "#120C0B" : "#1A0606";
      let m = document.querySelector('meta[name="theme-color"]');
      if (!m) { m = document.createElement("meta"); m.name = "theme-color"; document.head.appendChild(m); }
      m.setAttribute("content", c);
    } catch (e) {}
  }, [theme]);
  const [session, setSessionState] = useState(null);
  const [dailyLog, setDailyLogState] = useState({});
  const [snaps, setSnapsState] = useState([]);
  const [interests, setInterestsState] = useState(null);
  const [doneLog, setDoneLogState] = useState({});
  const [dayNotes, setDayNotesState] = useState({});
  const [calEvents, setCalEventsState] = useState([]);
  const [chats, setChatsState] = useState([]);
  const [gview, setGview] = useState("feed");

  useEffect(() => {
    (async () => {
      const [p, pl, dp, dpl, cm, vd, cs, pg, ps, tc, bk, th, se, dl, sn, it, dn, dnn, ce, ch] = await Promise.all([
        sget("pt:profile"), sget("pt:plan"), sget("pt:diet-prefs"), sget("pt:diet-plan"),
        sget("pt:commitments"), sget("pt:videos", true), sget("pt:custom-split"),
        sget("pt:progress"), sget("pt:group-posts", true), sget("pt:trainer-cfg", true),
        sget("pt:bookings", true), sget("pt:theme"), sget("pt:session"), sget("pt:daily-log"),
        sget("pt:snaps"), sget("pt:interests"), sget("pt:done-log"), sget("pt:day-notes"), sget("pt:cal-events"), sget("pt:chats", true),
      ]);
      if (p) setProfileState(p);
      if (pl) setPlanState(pl);
      if (dp) setDietPrefsState(dp);
      if (dpl) setDietPlanState(dpl);
      if (cm) setCommitmentsState(cm);
      if (vd) setVideosState(vd);
      if (cs) setCustomSplitState(cs);
      if (pg) setProgressState(pg);
      if (ps) setPostsState(ps);
      if (tc) setTrainerCfgState((d) => { const m = { ...d }; Object.keys(tc).forEach((k) => { if (tc[k] !== "" && tc[k] != null) m[k] = tc[k]; }); return m; });
      if (bk) setBookingsState(bk);
      if (th) setThemeState(th);
      if (se) setSessionState(se);
      if (dl) setDailyLogState(dl);
      if (sn) setSnapsState(sn);
      if (it) setInterestsState(it);
      if (dn) setDoneLogState(dn);
      if (dnn) setDayNotesState(dnn);
      if (ce) setCalEventsState(ce);
      if (ch) setChatsState(ch);
      setLoaded(true);
    })();
  }, []);

  const setProfile = (v) => { setProfileState(v); sset("pt:profile", v); };
  const setPlan = (v) => { setPlanState(v); sset("pt:plan", v); };
  const setDietPrefs = (v) => { setDietPrefsState(v); sset("pt:diet-prefs", v); };
  const setDietPlan = (v) => { setDietPlanState(v); sset("pt:diet-plan", v); };
  const setCommitments = (v) => { setCommitmentsState(v); sset("pt:commitments", v); };
  const setVideos = (v) => { setVideosState(v); sset("pt:videos", v, true); };
  const setCustomSplit = (v) => { setCustomSplitState(v); sset("pt:custom-split", v); };
  const setProgress = (v) => { setProgressState(v); sset("pt:progress", v); };
  const setPosts = (v) => { setPostsState(v); sset("pt:group-posts", v, true); };
  const setBookings = (v) => { setBookingsState(v); sset("pt:bookings", v, true); };
  const setTrainerCfg = (v) => { setTrainerCfgState(v); sset("pt:trainer-cfg", v, true); };
  const setTheme = (v) => { setThemeState(v); sset("pt:theme", v); };
  const setSession = (v) => { setSessionState(v); sset("pt:session", v); };
  const setDailyLog = (v) => { setDailyLogState(v); sset("pt:daily-log", v); };
  const setSnaps = (v) => { setSnapsState(v); sset("pt:snaps", v); };
  const setInterests = (v) => { setInterestsState(v); sset("pt:interests", v); };
  const setDoneLog = (v) => { setDoneLogState(v); sset("pt:done-log", v); };
  const setDayNotes = (v) => { setDayNotesState(v); sset("pt:day-notes", v); };
  const setCalEvents = (v) => { setCalEventsState(v); sset("pt:cal-events", v); };
  const setChats = (v) => { setChatsState(v); sset("pt:chats", v, true); };
  const registeredPeople = [...new Set([...(posts || []).map((p) => p.author), "PD Coach (Payton)"])].filter((n) => n && n !== (profile.name || "").trim());
  const noteGet = (kind, key, dk) => ((dayNotes[dk || localKey(new Date())] || {})[kind] || {})[key];
  const noteSet = (kind, key, val, dk) => {
    const d = dk && canLogDay(dk) ? dk : localKey(new Date());
    const day = { ...(dayNotes[d] || {}) };
    const k = { ...(day[kind] || {}) };
    const empty = val == null || val === "" || (typeof val === "object" && !(val.text || "").trim());
    if (empty) delete k[key]; else k[key] = val;
    day[kind] = k;
    setDayNotes({ ...dayNotes, [d]: day });
  };
  const todayISO = () => localKey(new Date());
  const isDone = (id, dk) => !!(doneLog[dk || todayISO()] || {})[id];
  const toggleDone = (id, dk) => {
    const d = dk || todayISO();
    if (!canLogDay(d)) return; /* more than a week late — locked in */
    const day = { ...(doneLog[d] || {}) };
    if (day[id]) delete day[id]; else day[id] = true;
    setDoneLog({ ...doneLog, [d]: day });
  };
  /* several check-offs at once (quick log "Check these off") */
  const setDoneMany = (changes, dk) => {
    const d = dk || todayISO();
    if (!canLogDay(d)) return;
    const day = { ...(doneLog[d] || {}) };
    Object.entries(changes).forEach(([id, on]) => { if (on) day[id] = true; else delete day[id]; });
    setDoneLog({ ...doneLog, [d]: day });
  };

  /* text-my-coach checklist built from today's checkmarks */
  const buildCheckin = () => {
    const now = new Date();
    const dateKey = localKey(now);
    const done = doneLog[dateKey] || {};
    const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
    const split = applySplitEdits(customSplit ? customSplit.days : SPLIT, !!customSplit);
    const today = (split || []).find((x) => x.day === weekday);
    const lines = [`PDray Performance check-in — ${weekday}, ${now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, ""];
    const items = trainItemsFor(weekday, customSplit);
    const wDone = items.filter((i) => done[i]).length;
    const notes0 = dayNotes[dateKey] || {};
    lines.push(`WORKOUT${today ? ` — ${today.focus}` : ""} (${wDone}/${items.length})`);
    items.forEach((i) => {
      lines.push(`${done[i] ? "✅" : "⬜️"} ${itemLabel(i, weekday)}`);
      const n = (notes0.train || {})[i];
      if (n) lines.push(`   ↳ actually did: ${n}`);
    });
    const tNote = (notes0.train || {})[weekday];
    if (tNote) lines.push(`📝 Session notes: ${tNote}`);
    const notes = dayNotes[dateKey] || {};
    const mealKeys = [];
    (dietPlan || "").split("\n").forEach((ln) => {
      const t = ln.trim();
      if (/^meal \d/i.test(t)) {
        const ci = t.indexOf(":");
        const k = (ci > 0 ? t.slice(0, ci) : t).replace(/\s*\(.*\)/, "");
        if (!mealKeys.includes(k)) mealKeys.push(k);
      }
    });
    if (mealKeys.length) {
      const mDone = mealKeys.filter((m) => done[`meal:${m}`]).length;
      lines.push("", `MEALS (${mDone}/${mealKeys.length})`);
      mealKeys.forEach((m) => {
        lines.push(`${done[`meal:${m}`] ? "✅" : "⬜️"} ${m}`);
        const sw = (notes.meals || {})[m];
        if (sw) lines.push(`   ↳ ate instead: ${sw.text} (≈${sw.cal} cal · ${sw.p}P/${sw.f}F/${sw.c}C est.)`);
      });
      const swaps = Object.values(notes.meals || {});
      if (swaps.length) {
        const tot = swaps.reduce((a, x) => ({ cal: a.cal + x.cal, p: a.p + x.p, f: a.f + x.f, c: a.c + x.c }), { cal: 0, p: 0, f: 0, c: 0 });
        lines.push(`   Swapped meals total: ≈${tot.cal} cal · ${tot.p}P/${tot.f}F/${tot.c}C (est.)`);
      }
    }
    if (commitments.length) {
      const cDone = commitments.filter((c) => (c.checks || []).includes(dateKey)).length;
      lines.push("", `COMMITMENTS (${cDone}/${commitments.length})`);
      commitments.forEach((c) => {
        lines.push(`${(c.checks || []).includes(dateKey) ? "✅" : "⬜️"} ${c.text}`);
        const cn = (notes.commits || {})[c.id];
        if (cn) lines.push(`   ↳ ${cn}`);
      });
    }
    const ql = notes.quick || {};
    if (ql.fuel) { const fa = analyzeFoods(ql.fuel); lines.push("", `WHAT I ATE: ${ql.fuel}`); if (fa.items.length) lines.push(`≈ ${fa.total.cal} cal · ${fa.total.p}P / ${fa.total.c}C / ${fa.total.f}F (est.)`); }
    if (ql.train) lines.push("", `WORKOUT NOTES: ${ql.train}`);
    if (ql.track) lines.push("", `COMMITMENT NOTES: ${ql.track}`);
    if (profile.name?.trim()) lines.push("", `— ${profile.name.trim()}`);
    return lines.join("\n");
  };
  /* per-tab list for copying into the group chat */
  const buildSection = (kind) => {
    const now = new Date();
    const dateKey = localKey(now);
    const done = doneLog[dateKey] || {};
    const notes = dayNotes[dateKey] || {};
    const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
    const dateLabel = now.toLocaleDateString("en-US", { month: "short", day: "numeric" });
    const lines = [];
    if (kind === "train") {
      const items = trainItemsFor(weekday, customSplit);
      const wDone = items.filter((i) => done[i]).length;
      lines.push(`${weekday} ${dateLabel} — workout (${wDone}/${items.length || 0})`);
      items.forEach((i) => {
        lines.push(`${done[i] ? "✅" : "⬜️"} ${itemLabel(i, weekday)}`);
        const n = (notes.train || {})[i];
        if (n) lines.push(`   ↳ ${n}`);
      });
      const tn = (notes.train || {})[weekday];
      if (tn) lines.push(`📝 ${tn}`);
    } else if (kind === "fuel") {
      const keys = [];
      (dietPlan || "").split("\n").forEach((ln) => {
        const t = ln.trim();
        if (/^meal \d/i.test(t)) {
          const ci = t.indexOf(":");
          const k = (ci > 0 ? t.slice(0, ci) : t).replace(/\s*\(.*\)/, "");
          if (!keys.includes(k)) keys.push(k);
        }
      });
      const mDone = keys.filter((m) => done[`meal:${m}`]).length;
      lines.push(`${weekday} ${dateLabel} — meals (${mDone}/${keys.length})`);
      keys.forEach((m) => {
        lines.push(`${done[`meal:${m}`] ? "✅" : "⬜️"} ${m}`);
        const sw = (notes.meals || {})[m];
        if (sw) lines.push(`   ↳ ate instead: ${sw.text} (≈${sw.cal} cal · ${sw.p}P/${sw.f}F/${sw.c}C est.)`);
      });
    } else {
      const cDone = commitments.filter((c) => (c.checks || []).includes(dateKey)).length;
      lines.push(`${weekday} ${dateLabel} — commitments (${cDone}/${commitments.length})`);
      commitments.forEach((c) => {
        lines.push(`${(c.checks || []).includes(dateKey) ? "✅" : "⬜️"} ${c.text}`);
        const cn = (notes.commits || {})[c.id];
        if (cn) lines.push(`   ↳ ${cn}`);
      });
    }
    return lines.join("\n");
  };

  const addSnap = (type, photo, label, video) => {
    const next = [{ id: Date.now().toString(), date: localKey(new Date()), type, photo, label: label || "", video: !!video }, ...snaps];
    const vids = next.filter((x) => x.video);
    const drop = new Set(vids.slice(3).map((x) => x.id));
    setSnaps(next.filter((x) => !drop.has(x.id)).slice(0, 30));
  };

  /* lock page scroll while the coach overlay is open */
  useEffect(() => {
    document.body.style.overflow = showCoach ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [showCoach]);

  /* declare color-scheme so browsers with forced/auto dark mode don't re-invert the light theme */
  useEffect(() => {
    try {
      document.documentElement.style.colorScheme = theme === "silver" ? "only light" : "dark";
      document.body.style.background = theme === "light" ? "#C63224" : theme === "silver" ? "#DCDCDF" : "#0B0B0C";
    } catch {}
  }, [theme]);

  const addBooking = (b) => setBookings([b, ...bookings].slice(0, 50));

  /* SEO / GEO: document head metadata + structured data */
  useEffect(() => {
    document.documentElement.lang = "en";
    document.title = "PDray Performance | Online Personal Training, Workouts & Nutrition Plans";
    const ensure = (attr, key, content) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) { el = document.createElement("meta"); el.setAttribute(attr, key); document.head.appendChild(el); }
      el.setAttribute("content", content);
    };
    ensure("name", "description", SEO_DESC);
    ensure("name", "keywords", "online personal training, personal trainer, Hyrox training program, custom workout plan, custom diet plan, body recomposition, muscle building, fat loss coaching, AI fitness coach, accountability coaching");
    ensure("name", "robots", "index, follow");
    ensure("property", "og:title", "PDray Performance — Online Personal Training");
    ensure("property", "og:description", SEO_DESC);
    ensure("property", "og:type", "website");
    let ld = document.getElementById("pd-jsonld");
    if (!ld) { ld = document.createElement("script"); ld.type = "application/ld+json"; ld.id = "pd-jsonld"; document.head.appendChild(ld); }
    ld.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "WebApplication",
          name: "PDray Performance",
          applicationCategory: "HealthApplication",
          operatingSystem: "Web",
          description: SEO_DESC,
          offers: PLANS.flatMap((p) => p.flat
            ? [{ "@type": "Offer", name: `${p.name} — ${p.sub}`, price: String(p.price), priceCurrency: "USD" }]
            : [{ "@type": "Offer", name: `${p.name} — monthly`, price: String(p.monthly), priceCurrency: "USD" },
               { "@type": "Offer", name: `${p.name} — ${PIF_LABEL} paid in full`, price: String(p.pifTotal), priceCurrency: "USD" }]),
        },
        {
          "@type": "FAQPage",
          mainEntity: [...INDUSTRY_FAQS, ...FAQS].map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        },
      ],
    });
  }, []);

  const addVideo = (v) => setVideos([...videos, v]);
  const removeVideo = (id) => setVideos(videos.filter((x) => x.id !== id));

  const aiPlatform = getPlatform(profile.aiPlatform);
  const AiLogo = aiPlatform.Logo;

  const toggleTrainer = () => {
    if (trainerMode) { setTrainerMode(false); return; }
    const stored = trainerCfg.pin || "4343";
    const entered = prompt("Enter your PIN — trainer or trainee:");
    if (entered === null) return;
    if (entered.trim() === stored) { setTrainerMode(true); return; }
    if (clientPinLogin(entered, trainerCfg.clients)) return;
    alert("PIN not recognized — trainees: ask your trainer for your personal PIN.");
  };

  const tabs = [
    { id: "groups", label: "Community", icon: Users },
    { id: "train", label: "Train", icon: Dumbbell },
    { id: "fuel", label: "Fuel", icon: Utensils },
    { id: "track", label: "Track", icon: CheckSquare },
    { id: "profile", label: "Profile", icon: User },
  ];

  return (
    <div className={theme === "light" ? "pd-light" : theme === "silver" ? "pd-silver" : "pd-dark"} style={{ background: INK, minHeight: "100vh", position: "relative", ...fontBody }}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&family=Great+Vibes&display=swap');
        /* dark palette — light is its exact RGB inversion (red accent stays) */
        /* light = coral satin, dark = deep wine satin — white type on both */
        .pd-light {
          --ink:#CF3525; --surface:#B92D1F; --surface2:#A8271A; --line:rgba(255,240,236,0.30);
          --paper:#FFFFFF; --muted:#FFF6F3; --red:#FFFFFF; --green:#16A34A;
          --satin: #FFFFFF; --on-satin:#B3261C;
          --ink-glass:rgba(176,36,24,0.94); --ink-glass2:rgba(186,40,27,0.95);
        }
        .pd-dark {
          --ink:#0B0B0C; --surface:#151517; --surface2:#1D1D20; --line:rgba(255,255,255,0.13);
          --paper:#FFFFFF; --muted:#C4C4CA; --red:#FF5B47; --green:#16A34A;
          --satin: #D6402D; --on-satin:#FFFFFF;
          --ink-glass:rgba(40,12,11,0.92); --ink-glass2:rgba(30,10,9,0.95);
        }
        .pd-silver {
          --ink:#DCDCDF; --surface:#EEEEF0; --surface2:#E3E3E6; --line:rgba(10,10,13,0.13);
          --paper:#C8261D; --muted:#B0271D; --red:#C8261D; --green:#16A34A;
          --satin: #CF3727; --on-satin:#FFFFFF;
          --ink-glass:rgba(222,222,225,0.94); --ink-glass2:rgba(232,232,235,0.96);
        }
        * { box-sizing: border-box; }
        @keyframes pdfade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
        @keyframes pdblink { 0%, 100% { opacity: 1; } 50% { opacity: 0.25; } }
        @keyframes pdPoseA { 0%, 42% { opacity: 1; } 50%, 92% { opacity: 0; } 100% { opacity: 1; } }
        @keyframes pdPoseB { 0%, 42% { opacity: 0; } 50%, 92% { opacity: 1; } 100% { opacity: 0; } }
        @keyframes pdSteam { 0% { transform: translateY(0); opacity: 0; } 30% { opacity: 1; } 100% { transform: translateY(-10px); opacity: 0; } }
        @keyframes pdSlide { from { transform: translateX(0); } to { transform: translateX(-30px); } }
        @keyframes pdBreathe { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.025); } }
        /* phone-width header: icons only, smaller wordmark */
        .fuel-cols { display: grid; grid-template-columns: 1fr; gap: 20px; align-items: start; }
        @media (min-width: 900px) { .fuel-cols { grid-template-columns: 5fr 6fr; } }
        @media (max-width: 520px) {
          .brand-a { font-size: 21px !important; letter-spacing: 0.01em !important; }
          .brand-slash { font-size: 16px !important; }
          .brand-b { font-size: 14px !important; letter-spacing: 0.1em !important; }
        }
        ::selection { background: ${RED}; color: ${PAPER}; }
        select option { background: ${SURFACE2}; }
        input:focus, select:focus, textarea:focus { border-color: ${RED} !important; }
        button:focus-visible, input:focus-visible { outline: 2px solid ${RED}; outline-offset: 2px; }
        /* ---- background: faint red + white blotches, slowly drifting, with a little film grain ---- */
        .pd-blot { position: fixed; inset: 0; overflow: hidden; pointer-events: none; z-index: 0; }
        .pd-blot i { position: absolute; border-radius: 50%; will-change: transform; animation: pdBlobA 40s ease-in-out infinite alternate; }
        .pd-blot i:nth-child(1) { width: 70vmax; height: 56vmax; left: -22vmax; top: -24vmax; background: radial-gradient(closest-side, rgba(232,64,47,0.30), rgba(232,64,47,0.10) 55%, rgba(232,64,47,0)); animation-duration: 44s; }
        .pd-blot i:nth-child(2) { width: 46vmax; height: 40vmax; right: -12vmax; top: 6vh; background: radial-gradient(closest-side, rgba(255,255,255,0.14), rgba(255,255,255,0.04) 55%, rgba(255,255,255,0)); animation-name: pdBlobB; animation-duration: 38s; animation-delay: -9s; }
        .pd-blot i:nth-child(3) { width: 64vmax; height: 52vmax; right: -24vmax; bottom: -28vmax; background: radial-gradient(closest-side, rgba(232,64,47,0.26), rgba(232,64,47,0.08) 55%, rgba(232,64,47,0)); animation-name: pdBlobB; animation-duration: 50s; animation-delay: -21s; }
        .pd-blot i:nth-child(4) { width: 38vmax; height: 34vmax; left: 22vw; top: 42vh; background: radial-gradient(closest-side, rgba(255,255,255,0.10), rgba(255,255,255,0)); animation-duration: 56s; animation-delay: -14s; }
        .pd-blot i:nth-child(5) { width: 34vmax; height: 30vmax; left: -10vmax; bottom: -6vh; background: radial-gradient(closest-side, rgba(255,255,255,0.09), rgba(255,255,255,0)); animation-name: pdBlobB; animation-duration: 46s; animation-delay: -30s; }
        .pd-blot i:nth-child(6) { width: 42vmax; height: 36vmax; left: 46vw; top: -20vmax; background: radial-gradient(closest-side, rgba(232,64,47,0.14), rgba(232,64,47,0)); animation-duration: 60s; animation-delay: -5s; }
        .pd-blot::after { content: ""; position: absolute; inset: 0; opacity: 0.18; mix-blend-mode: overlay;
          background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>"); }
        .pd-light .pd-blot { background: linear-gradient(118deg, #8E1B12 0%, #B9291B 9%, #D93E2B 18%, #EF7A62 27%, #D13A28 36%, #A4241A 45%, #8A1A11 51%, #B02A1C 57%, #DC4530 66%, #F2876E 73%, #CF3828 81%, #A1231A 90%, #861910 100%);
          background-size: 180% 180%; animation: pdSatin 34s ease-in-out infinite alternate; }
        .pd-light .pd-blot i:nth-child(odd) { background: radial-gradient(closest-side, rgba(255,232,224,0.30), rgba(255,232,224,0.09) 55%, rgba(255,232,224,0)); }
        .pd-light .pd-blot i:nth-child(even) { background: radial-gradient(closest-side, rgba(90,10,6,0.30), rgba(90,10,6,0.08) 55%, rgba(90,10,6,0)); }
        .pd-light .pd-blot::before { content: ""; position: absolute; inset: -25%; pointer-events: none; animation: pdFold 18s ease-in-out infinite alternate; will-change: transform; background: linear-gradient(118deg, transparent 14%, rgba(255,255,255,0.10) 22%, rgba(255,255,255,0.03) 26%, transparent 33%, transparent 48%, rgba(0,0,0,0.16) 54%, transparent 60%, rgba(255,255,255,0.08) 70%, transparent 78%); }
        .pd-dark .pd-blot { background: linear-gradient(118deg, #6E1510 0%, #2A0A08 9%, #121215 18%, #2E2E34 27%, #111114 36%, #1C0907 44%, #7A1610 50%, #240907 56%, #0E0E10 65%, #34343B 73%, #141417 81%, #1E0806 90%, #5E120D 100%);
          background-size: 180% 180%; animation: pdSatin 34s ease-in-out infinite alternate; }
        .pd-dark .pd-blot i:nth-child(odd) { background: radial-gradient(closest-side, rgba(255,255,255,0.08), rgba(255,255,255,0.02) 55%, rgba(255,255,255,0)); }
        .pd-dark .pd-blot i:nth-child(even) { background: radial-gradient(closest-side, rgba(214,40,30,0.20), rgba(214,40,30,0.06) 55%, rgba(214,40,30,0)); }
        .pd-dark .pd-blot::before, .pd-silver .pd-blot::before { content: ""; position: absolute; inset: -25%; pointer-events: none; animation: pdFold 18s ease-in-out infinite alternate; will-change: transform; }
        .pd-dark .pd-blot::before { background: linear-gradient(118deg, transparent 14%, rgba(255,255,255,0.07) 22%, rgba(255,255,255,0.02) 26%, transparent 33%, transparent 50%, rgba(255,255,255,0.055) 58%, transparent 66%, transparent 80%, rgba(255,90,70,0.05) 86%, transparent 92%); }
        .pd-silver .pd-blot { background: linear-gradient(118deg, #EFDCD9 0%, #F8F1F0 9%, #FAFAFB 18%, #E3E3E7 27%, #F6F6F7 36%, #F4E8E6 44%, #EFD9D5 50%, #F6EEEC 56%, #FBFBFC 65%, #E2E2E6 73%, #F7F7F8 81%, #F3E5E2 90%, #ECD4D0 100%);
          background-size: 180% 180%; animation: pdSatin 34s ease-in-out infinite alternate; }
        .pd-silver .pd-blot i:nth-child(odd) { background: radial-gradient(closest-side, rgba(255,255,255,0.55), rgba(255,255,255,0.15) 55%, rgba(255,255,255,0)); }
        .pd-silver .pd-blot i:nth-child(even) { background: radial-gradient(closest-side, rgba(200,38,29,0.07), rgba(200,38,29,0.02) 55%, rgba(200,38,29,0)); }
        .pd-silver .pd-blot::before { background: linear-gradient(118deg, transparent 14%, rgba(255,255,255,0.45) 22%, rgba(255,255,255,0.12) 26%, transparent 33%, transparent 50%, rgba(255,255,255,0.35) 58%, transparent 66%, transparent 80%, rgba(200,38,29,0.05) 86%, transparent 92%); }
        .pd-silver .pd-blot::after { mix-blend-mode: multiply; opacity: 0.05; }
        .pd-silver .pd-mq, .pd-dark .pd-mq { background: linear-gradient(110deg, #8E1A12 0%, #C3241B 20%, #E2402D 34%, #F08A72 44%, #D6402D 56%, #B5281B 74%, #C93424 88%, #8E1A12 100%); background-size: 220% 100%; }
        .pd-light .pd-mq-item b { color: #FF5B47; }
        .pd-dark .pd-mq-item b, .pd-silver .pd-mq-item b { color: #FFFFFF; }
        .pd-silver .pd-btn.ghost:not([style*="12px 4px"]) { border-color: rgba(10,10,13,0.35) !important; background: rgba(255,255,255,0.45) !important; }
        .pd-silver .pd-btn.ghost:hover { border-color: #C8261D !important; }
        .pd-silver .pd-lift:hover { box-shadow: 0 22px 44px rgba(0,0,0,0.14), 0 0 0 1px rgba(200,38,29,0.4); }
        .pd-dark .pd-lift:hover { box-shadow: 0 22px 44px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,91,71,0.45); }
        @keyframes pdFold { from { transform: translateX(-7%) translateY(2%); } to { transform: translateX(7%) translateY(-2%); } }
        .pd-blot::after { opacity: 0.12; }
        @keyframes pdSatin { from { background-position: 0% 30%; } to { background-position: 100% 70%; } }
        .pd-light .pd-mq { background: linear-gradient(110deg, #050506 0%, #232327 20%, #3E3E45 34%, #16161A 48%, #0A0A0C 60%, #2E2E34 74%, #1A1A1E 88%, #050506 100%); background-size: 220% 100%; }
        .pd-btn.ghost:not([style*="12px 4px"]) { border-color: rgba(255,255,255,0.6) !important; background: rgba(255,255,255,0.08) !important; }
        .pd-btn.ghost:hover { border-color: #FFFFFF !important; }
        /* workouts keep their original look in every theme: solid dark cards, red sets & superset stripes */
        .pd-classic { --ink:#0A0A0B; --surface:#141416; --surface2:#1B1B1E; --line:#2A2A30; --paper:#F7F7F4; --muted:#B4B4BC; --red:#D6402D; --green:#16A34A;
          --glass:#141416; --glass2:#1B1B1E; --sheen:none; --on-satin:#FFFFFF;
          --satin: #CF3727; }
        .pd-classic [style*="background: var(--surface)"] { -webkit-backdrop-filter: none; backdrop-filter: none; }
        .pd-light .pd-classic { --ink:#CF3525; --surface:#B92D1F; --surface2:#A8271A; --line:rgba(255,240,236,0.30); --paper:#FFFFFF; --muted:#FFF6F3; --red:#FFFFFF; --glass:rgba(122,20,13,0.56); --glass2:rgba(106,16,10,0.62); --flat2:#8A1A11; --satin:#FFFFFF; --on-satin:#B3261C; }
        .pd-dark .pd-classic { --on-satin:#FFFFFF; --satin:#D6402D; }
        .pd-silver .pd-classic { --ink:#DCDCDF; --surface:#FFFFFF; --surface2:#F2F2F4; --line:rgba(200,38,29,0.18); --paper:#C8261D; --muted:#B0271D; --red:#C8261D; --glass:#FFFFFF; --glass2:#F2F2F4; --flat2:#F2F2F4; --on-satin:#FFFFFF; --satin:#CF3727; }
        [style*="background: var(--satin)"] { border-color: transparent !important; }
        /* pop-ups: a glass card's blur would trap a fixed pop-up inside it, so drop the blur while one is open, and make the pop-up panel solid */
        [style*="background: var(--surface"]:has([style*="position: fixed"]) { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
        [style*="position: fixed"] > [style*="background: var(--surface"] { background-color: var(--flat2) !important; background-image: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
        /* accountability cards stand apart: white satin on coral, bright red on black, light red on silver */
        /* silver: soft light-red card so it stands out without shouting */
        .pd-silver .pd-acct { --paper:#C8261D; --muted:#B0271D; --red:#C8261D; --line:rgba(200,38,29,0.28); --surface2:#FFF8F6; --flat2:#FFF8F6; --satin:#CF3727; --on-satin:#FFFFFF;
          background: linear-gradient(118deg, #F6CBC2 0%, #FBE2DD 24%, #F3BEB3 46%, #FADAD4 62%, #F4C4BA 82%, #F8D3CC 100%) !important; border-color: rgba(200,38,29,0.45) !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; box-shadow: 0 10px 26px rgba(160,30,20,0.22); }
        .pd-silver .pd-acct, .pd-silver .pd-acct * { text-shadow: none !important; }
        .pd-silver .pd-acct [style*="rgb(234, 179, 8)"] { color: #B7791F !important; }
        /* black theme: red card, white type, black number boxes */
        .pd-dark .pd-acct { --paper:#FFFFFF; --muted:#E9D6D3; --red:#FFFFFF; --line:rgba(255,255,255,0.22); --surface2:rgba(8,5,5,0.55); --flat2:rgba(8,5,5,0.55); --satin:#FF5B47; --on-satin:#FFFFFF;
          background: linear-gradient(118deg, rgba(150,32,22,0.42) 0%, rgba(200,56,40,0.34) 30%, rgba(236,110,90,0.30) 48%, rgba(190,50,36,0.34) 66%, rgba(140,28,20,0.42) 100%), rgba(20,12,12,0.55) !important; border-color: rgba(255,91,71,0.38) !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; box-shadow: 0 8px 22px rgba(0,0,0,0.3); }
        .pd-dark .pd-acct, .pd-dark .pd-acct * { text-shadow: 0 1px 2px rgba(60,6,4,0.4) !important; }
        .pd-dark .pd-acct [style*="background: var(--surface2)"] { --muted:#C4C4CA; --red:#FF5B47; --line:rgba(255,255,255,0.08); border-color: rgba(0,0,0,0.5) !important; }
        .pd-light .pd-acct { --paper:#2A0C09; --muted:#6E1E16; --red:#A8201A; --line:rgba(160,30,20,0.25); --surface2:#FDEBE7; --glass2:#FDEBE7; --glass:#FFFFFF; --flat2:#FDEBE7; --sheen:none; --satin:#CF3727; --on-satin:#FFFFFF;
          background: linear-gradient(118deg, #F2BFB5 0%, #F8D6CF 24%, #EEB0A4 46%, #F6D0C8 62%, #F0B9AE 82%, #F5CAC1 100%) !important; border-color: rgba(255,255,255,0.45) !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; box-shadow: 0 10px 28px rgba(60,6,4,0.28); }
        .pd-light .pd-acct, .pd-light .pd-acct * { text-shadow: none !important; }
        .pd-light .pd-acct [style*="rgb(234, 179, 8)"] { color: #B7791F !important; }
        /* coral: the scrolling ticker is white satin with red type */
        .pd-light .pd-mq { background: linear-gradient(110deg, #E6E6EA 0%, #FFFFFF 20%, #F3F3F5 34%, #FFFFFF 48%, #E4E4E8 60%, #FFFFFF 74%, #F0F0F3 88%, #E6E6EA 100%) !important; background-size: 220% 100% !important; }
        .pd-light .pd-mq-item { color: #C8261D; }
        .pd-light .pd-mq-item b { color: #E2402D !important; }
        .pd-light .pd-mq, .pd-light .pd-mq * { text-shadow: none !important; }
        /* coral: red tab bar, active tab is a white pill with a red icon */
        .pd-light .pd-navbar { border-color: rgba(255,255,255,0.28) !important; box-shadow: 0 8px 26px rgba(90,10,6,0.45) !important; }
        .pd-light .pd-navbtn[data-on="1"] { background: #FFFFFF !important; text-shadow: none !important; box-shadow: 0 2px 8px rgba(90,10,6,0.3); }
        .pd-light .pd-navbtn[data-on="1"] svg { stroke: #C8261D; fill: rgba(200,38,29,0.14); }
        .pd-light .pd-navbtn[data-on="1"] span { color: #C8261D !important; border-color: #C8261D !important; }
        @keyframes pdMicPulse { 0%, 100% { box-shadow: 0 0 0 3px rgba(232,64,47,0.30); } 50% { box-shadow: 0 0 0 9px rgba(232,64,47,0.10); } }
        .pd-mic-on { animation: pdMicPulse 1.3s ease-in-out infinite; }
        /* silver: red icons and labels in the tab bar */
        .pd-silver .pd-navbtn svg { stroke: #C8261D; }
        .pd-silver .pd-navbtn span { color: #C8261D !important; border-color: #C8261D !important; }
        .pd-silver .pd-navbtn[data-on="1"] svg { stroke: #A8201A; fill: rgba(200,38,29,0.16); }
        .pd-silver .pd-navbtn[data-on="1"] span { color: #A8201A !important; }
        /* calendar blocks: crisp text, no glow; on coral the red blocks flip to white with red type */
        .pd-calev, .pd-calev * { text-shadow: none !important; }
        .pd-light .pd-calev[data-c="red"] { background: #FFFFFF !important; color: #C8261D !important; box-shadow: 0 1px 4px rgba(90,10,6,0.25); }
        /* while a pop-up is open, lift the page above the bottom tab bar and chat button so nothing covers it */
        main:has([style*="position: fixed"][style*="inset: 0"]) { z-index: 200 !important; }
        .pd-danger { color: #FF6B57 !important; }
        .pd-silver .pd-danger { color: #C4301E !important; }
        /* dropdowns: our own chevron with room on the right so it never crowds the edge */
        .pd-light, .pd-dark { --chev: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23FFFFFF' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\"); }
        .pd-silver, .pd-silver .pd-classic { --chev: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23C8261D' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\"); }
        .pd-light .pd-classic, .pd-dark .pd-classic { --chev: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='%23FFFFFF' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\"); }
        html select, html select[style] { -webkit-appearance: none !important; appearance: none !important; padding-right: 40px !important; background-image: var(--chev) !important; background-repeat: no-repeat !important; background-position: right 14px center !important; background-size: 14px 14px !important; }
        select::-ms-expand { display: none; }
        .pd-swatch { width: 18px; height: 18px; border-radius: 50%; display: block; box-shadow: inset 0 0 0 1px rgba(255,255,255,0.35); }
        .pd-swatch[data-t="light"] { background: linear-gradient(135deg, #C3241B, #F08A72 38%, #E2402D 58%, #160404 100%); }
        .pd-swatch[data-t="dark"] { background: linear-gradient(135deg, #050506, #4A4A52 45%, #16161A 62%, #D6281E 100%); }
        .pd-swatch[data-t="silver"] { background: linear-gradient(135deg, #C4C4C9, #FFFFFF 45%, #D6D6DA 62%, #C8261D 100%); box-shadow: inset 0 0 0 1px rgba(0,0,0,0.2); }
        [style*="var(--satin)"], [style*="var(--satin)"] * { color: var(--on-satin) !important; }
        [style*="var(--satin)"] svg { stroke: var(--on-satin); }
        [style*="var(--satin)"] { box-shadow: 0 6px 18px rgba(60,4,6,0.22); }
        .pd-btn.solid:hover { box-shadow: 0 12px 28px rgba(60,4,6,0.35) !important; }
        .pd-light .pd-lift:hover { box-shadow: 0 22px 44px rgba(80,6,6,0.35), 0 0 0 1px rgba(255,255,255,0.4); }
        /* ---- satin on every section, card, field and bar ---- */
        .pd-light, .pd-dark { --sheen: linear-gradient(118deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.08) 22%, rgba(255,255,255,0.02) 36%, rgba(0,0,0,0.12) 56%, rgba(255,255,255,0.06) 76%, rgba(255,255,255,0) 100%); }
        .pd-dark { --sheen: linear-gradient(118deg, rgba(255,255,255,0.01) 0%, rgba(255,255,255,0.11) 22%, rgba(255,255,255,0.03) 36%, rgba(0,0,0,0.25) 56%, rgba(255,255,255,0.08) 76%, rgba(255,255,255,0.01) 100%); }
        .pd-silver { --sheen: linear-gradient(118deg, rgba(255,255,255,0.2) 0%, rgba(255,255,255,0.8) 22%, rgba(255,255,255,0.25) 38%, rgba(0,0,0,0.06) 58%, rgba(255,255,255,0.65) 78%, rgba(255,255,255,0.15) 100%); }
        [style*="background: var(--surface)"], [style*="background: var(--ink-glass"] { background-image: var(--sheen) !important; }
        button[style*="background: var(--surface"], a[style*="background: var(--surface"], input[style*="background: var(--surface"], select[style*="background: var(--surface"], textarea[style*="background: var(--surface"] { background-image: none !important; }
        /* sections are see-through satin glass over the satin background */
        .pd-light { --glass: rgba(122,20,13,0.56); --glass2: rgba(106,16,10,0.62); }
        .pd-dark { --glass: rgba(14,10,10,0.58); --glass2: rgba(10,8,8,0.62); }
        .pd-silver { --glass: rgba(255,250,249,0.80); --glass2: rgba(255,252,251,0.86); }
        [style*="background: var(--surface)"] { background-color: var(--glass) !important; -webkit-backdrop-filter: blur(6px) saturate(1.15); backdrop-filter: blur(6px) saturate(1.15); }
        /* small tiles, pills, chips and fields: flat solid fill, no satin */
        .pd-light { --flat2: #8A1A11; } .pd-dark { --flat2: #1C1C1F; } .pd-silver { --flat2: #F2F2F4; } .pd-classic { --flat2: #1B1B1E; }
        /* legibility halo: text stays readable over every part of the satin (dark halo on red/black, white halo on silver) */
        .pd-light { text-shadow: 0 1px 2px rgba(40,3,2,0.8), 0 0 8px rgba(60,6,4,0.55), 0 0 20px rgba(50,5,3,0.6); }
        .pd-dark { text-shadow: 0 1px 2px rgba(0,0,0,0.6), 0 0 16px rgba(0,0,0,0.55); }
        .pd-silver { text-shadow: 0 0 3px rgba(255,255,255,1), 0 0 14px rgba(255,255,255,0.95), 0 0 28px rgba(255,255,255,0.8); }
        .pd-silver .pd-mq, .pd-silver .pd-mq *, .pd-dark .pd-mq, .pd-dark .pd-mq * { text-shadow: 0 1px 2px rgba(0,0,0,0.6), 0 0 12px rgba(0,0,0,0.45); }
        .pd-light button, .pd-dark button, .pd-silver button, .pd-light a, .pd-dark a, .pd-silver a { text-shadow: inherit; }
        [style*="var(--satin)"], [style*="var(--satin)"] *, .pd-classic, .pd-classic *, input, textarea, select, option, .pd-swatch { text-shadow: none !important; }
        [style*="background: var(--surface2)"] { background-color: var(--flat2) !important; background-image: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
        @keyframes pdBlobA { 0% { transform: translate(0, 0) scale(1); } 50% { transform: translate(6vw, 5vh) scale(1.1); } 100% { transform: translate(-4vw, 9vh) scale(0.94); } }
        @keyframes pdBlobB { 0% { transform: translate(0, 0) scale(1.04); } 50% { transform: translate(-7vw, -4vh) scale(0.92); } 100% { transform: translate(5vw, -8vh) scale(1.1); } }

        /* ---- website ---- */
        .pd-mq { background: linear-gradient(110deg, #C3241B 0%, #E2402D 18%, #F5937B 30%, #E6472F 42%, #D3301F 55%, #F27C62 68%, #E2402D 82%, #C3241B 100%); background-size: 220% 100%; animation: pdSheen 14s ease-in-out infinite alternate; overflow: hidden; position: relative; z-index: 2;
          -webkit-mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent); mask-image: linear-gradient(90deg, transparent, #000 5%, #000 95%, transparent); }
        .pd-mq-track { display: flex; width: max-content; animation: pdMq 42s linear infinite; }
        .pd-mq:hover .pd-mq-track { animation-play-state: paused; }
        .pd-mq-item { font-family: 'Oswald', sans-serif; font-weight: 600; font-size: 15px; letter-spacing: 0.14em; text-transform: uppercase; color: #fff; padding: 13px 0; white-space: nowrap; display: inline-flex; align-items: center; }
        .pd-mq-item b { font-weight: 400; color: rgba(255,255,255,0.75); margin: 0 22px; font-size: 13px; }
        @keyframes pdMq { to { transform: translateX(-50%); } }
        .pd-btn { position: relative; overflow: hidden; transition: transform .18s ease, box-shadow .2s ease, border-color .2s ease, background .2s ease; }
        .pd-btn:hover { transform: translateY(-2px); }
        .pd-btn:active { transform: translateY(0) scale(.98); }
        .pd-btn.solid:hover { box-shadow: 0 12px 28px rgba(232,64,47,0.42); }
        .pd-btn.ghost:hover { border-color: #E8402F !important; }
        @keyframes pdSheen { from { background-position: 0% 50%; } to { background-position: 100% 50%; } }
        .pd-satin-move { background-size: 200% 100% !important; transition: background-position .6s ease; }
        .pd-satin-move:hover { background-position: 100% 50% !important; }
        .pd-lift { transition: transform .28s cubic-bezier(.2,.7,.2,1), box-shadow .28s ease, border-color .28s ease; }
        .pd-lift:hover { transform: translateY(-5px); box-shadow: 0 22px 44px rgba(0,0,0,0.32), 0 0 0 1px rgba(232,64,47,0.4); }
        .pd-glow { animation: pdGlow 3.6s ease-in-out infinite; }
        @keyframes pdGlow { 0%, 100% { box-shadow: 0 0 40px rgba(232,64,47,0.10); } 50% { box-shadow: 0 0 70px rgba(232,64,47,0.28); } }
        .pd-float { animation: pdFloat 6.5s ease-in-out infinite; }
        .pd-float.late { animation-delay: -3.2s; }
        @keyframes pdFloat { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-12px); } }
        .pd-hero-in > * { animation: pdUp .8s cubic-bezier(.2,.7,.2,1) both; }
        .pd-hero-in > *:nth-child(2) { animation-delay: .08s; } .pd-hero-in > *:nth-child(3) { animation-delay: .16s; }
        .pd-hero-in > *:nth-child(4) { animation-delay: .24s; } .pd-hero-in > *:nth-child(5) { animation-delay: .32s; } .pd-hero-in > *:nth-child(6) { animation-delay: .4s; }
        @keyframes pdUp { from { opacity: 0; transform: translateY(22px); } to { opacity: 1; transform: none; } }
        .pd-rv-on .pd-rv { opacity: 0; transform: translateY(28px); transition: opacity .75s cubic-bezier(.2,.7,.2,1), transform .75s cubic-bezier(.2,.7,.2,1); }
        .pd-rv-on .pd-rv.in { opacity: 1; transform: none; }
        .pd-rv-on .pd-rv .pd-stg > * { opacity: 0; transform: translateY(22px); transition: opacity .7s cubic-bezier(.2,.7,.2,1), transform .7s cubic-bezier(.2,.7,.2,1); }
        .pd-rv-on .pd-rv.in .pd-stg > * { opacity: 1; transform: none; }
        .pd-rv.in .pd-stg > *:nth-child(2) { transition-delay: .09s; } .pd-rv.in .pd-stg > *:nth-child(3) { transition-delay: .18s; }
        .pd-rv.in .pd-stg > *:nth-child(4) { transition-delay: .27s; } .pd-rv.in .pd-stg > *:nth-child(5) { transition-delay: .36s; }
        .pd-rv-on .pd-rv .pd-stg > .pd-lift { transition: opacity .7s cubic-bezier(.2,.7,.2,1), transform .7s cubic-bezier(.2,.7,.2,1), box-shadow .28s ease, border-color .28s ease; }
        .pd-rv-on .pd-rv.in .pd-stg > .pd-lift:hover { transform: translateY(-5px); transition-delay: 0s; }

        /* ---- app ---- */
        .pd-tabin { animation: pdUp .42s cubic-bezier(.2,.7,.2,1) backwards; }
        .pd-pop { animation: pdPop .38s cubic-bezier(.3,1.6,.5,1) both; }
        @keyframes pdPop { 0% { transform: scale(.7); } 60% { transform: scale(1.18); } 100% { transform: scale(1); } }
        .pd-check { animation: pdCheck .42s cubic-bezier(.3,1.6,.5,1) both; }
        @keyframes pdCheck { 0% { transform: scale(.4) rotate(-12deg); opacity: .2; } 60% { transform: scale(1.25); opacity: 1; } 100% { transform: scale(1); } }
        .pd-donebox.on { animation: pdRing .5s ease-out; }
        @keyframes pdRing { 0% { box-shadow: 0 0 0 0 rgba(22,163,74,0.55); } 100% { box-shadow: 0 0 0 10px rgba(22,163,74,0); } }
        @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } .pd-rv-on .pd-rv, .pd-rv-on .pd-rv .pd-stg > * { opacity: 1 !important; transform: none !important; } }
      `}</style>

      <Blotches />
      {showSite ? <MarketingSite signedIn={!!session} theme={theme} setTheme={setTheme} onOpenApp={(to) => {
        setShowSite(false);
        if (["train", "fuel", "track", "profile"].includes(to)) { setTab(to); setPage("home"); }
        else if (to === "pricing" || to === "faq") setPage(to);
        try { window.scrollTo(0, 0); } catch (e) {}
      }} /> : <>
      {/* header — menu left, brand centered, theme + avatar right */}
      <header className="sticky top-0" style={{ background: "var(--ink-glass)", backdropFilter: "blur(8px)", WebkitBackdropFilter: "blur(8px)", borderBottom: `1px solid ${LINE}`, zIndex: 50, paddingTop: "env(safe-area-inset-top)" }}>
      <div className="flex items-center justify-between px-4 py-3" style={{ position: "relative" }}>
        <button onClick={() => setShowMenu(true)} aria-label="Open menu" title="Menu"
          style={{ background: "rgba(232,64,47,0.08)", border: "1px solid rgba(232,64,47,0.35)", borderRadius: 12, padding: "7px 8px", cursor: "pointer", display: "flex", alignItems: "center" }}>
          <Menu size={18} color={RED} />
        </button>
        <button onClick={() => setShowSite(true)} aria-label="Back to website" title="Back to website" className="hidden md:flex items-center gap-1"
          style={{ ...fontBody, fontWeight: 600, fontSize: 13.5, color: PAPER, background: "none", border: `1px solid ${LINE}`, borderRadius: 10, padding: "7px 11px", cursor: "pointer", position: "absolute", left: 64 }}>
          <ChevronLeft size={15} /> Website
        </button>
        <button onClick={() => setShowSite(true)} aria-label="Back to website" title="Back to website" className="flex md:hidden items-center justify-center"
          style={{ width: 34, height: 34, background: "transparent", border: `1px solid ${LINE}`, borderRadius: 12, cursor: "pointer", position: "absolute", left: 62, padding: 0 }}>
          <Globe size={16} color={PAPER} />
        </button>
        <h1 onClick={() => setPage("home")} className="flex items-baseline gap-2" aria-label="PDray Performance — online personal training"
          style={{ margin: 0, position: "absolute", left: "50%", transform: "translateX(-50%)", cursor: "pointer", whiteSpace: "nowrap" }}>
          <span className="brand-a" style={{ ...fontDisplay, fontStyle: "italic", color: PAPER, fontSize: 27, fontWeight: 400, letterSpacing: "0.04em", textTransform: "lowercase" }}>pdray</span>
          <span className="brand-slash" style={{ color: RED, fontWeight: 700, fontSize: 22, transform: "skewX(-12deg)", display: "inline-block" }} aria-hidden="true">/</span>
          <span className="brand-b" style={{ ...fontDisplay, color: PAPER, fontSize: 22, fontWeight: 400, letterSpacing: "0.18em" }}>PERFORMANCE</span>
        </h1>
        <div className="flex items-center gap-2">
          <ThemeSwatch theme={theme} setTheme={setTheme} />
          {session && (
            <button onClick={() => setShowAccount((v) => !v)} aria-label="Account menu" title={profile.name || "Account"}
              style={{ width: 32, height: 32, borderRadius: 99, overflow: "hidden", border: `1.5px solid ${showAccount ? RED : "rgba(232,64,47,0.45)"}`, background: SURFACE2, cursor: "pointer", padding: 0, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              {profile.avatar
                ? <img src={profile.avatar} alt="Profile" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                : <span style={{ ...fontDisplay, color: RED, fontSize: 13 }}>{(profile.name || "A")[0].toUpperCase()}</span>}
            </button>
          )}
        </div>
      </div>
      </header>

      {trainerMode && (
        <div className="flex items-center justify-center gap-2" style={{ background: SATIN, padding: "5px 10px" }}>
          <Unlock size={12} color="#fff" />
          <span style={{ ...fontDisplay, color: "#fff", fontSize: 10, letterSpacing: "0.16em" }} className="uppercase">
            Trainer mode — dashed red cards are visible only to you
          </span>
        </div>
      )}

      {/* slide-in menu */}
      {showMenu && (
        <div onClick={() => setShowMenu(false)} style={{ position: "fixed", inset: 0, zIndex: 90, background: "rgba(0,0,0,0.58)" }}>
          <div onClick={(e) => e.stopPropagation()}
            style={{ position: "absolute", top: 0, left: 0, bottom: 0, width: 286, background: SURFACE, borderRight: `1px solid ${LINE}`, padding: "calc(18px + env(safe-area-inset-top)) 16px calc(18px + env(safe-area-inset-bottom))", overflowY: "auto", display: "flex", flexDirection: "column" }}>
            <div className="flex items-center justify-between" style={{ marginBottom: 16 }}>
              <span className="flex items-baseline gap-1">
                <span style={{ ...fontDisplay, fontStyle: "italic", color: PAPER, fontSize: 21, fontWeight: 400, textTransform: "lowercase" }}>pdray</span>
                <span style={{ color: RED, fontWeight: 700, fontSize: 17, transform: "skewX(-12deg)", display: "inline-block" }}>/</span>
              </span>
              <button onClick={() => setShowMenu(false)} aria-label="Close menu" style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 99, width: 30, height: 30, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer" }}>
                <X size={15} color={PAPER} />
              </button>
            </div>
            {[["home", "Home"], ["pricing", "About & Pricing"], ["faq", "FAQ"]].map(([id, label]) => (
              <button key={id} onClick={() => { setPage(id); setShowMenu(false); }}
                className="flex items-center justify-between w-full"
                style={{ ...fontDisplay, fontSize: 13, letterSpacing: "0.14em", background: page === id ? SURFACE2 : "none", border: "none", borderLeft: `3px solid ${page === id ? RED : "transparent"}`, borderRadius: 10, cursor: "pointer", padding: "11px 12px", color: page === id ? RED : PAPER, textAlign: "left" }}
                >
                <span className="uppercase">{label}</span>
                <ChevronRight size={14} color={page === id ? RED : MUTED} />
              </button>
            ))}
            <button onClick={() => { setShowSite(true); setShowMenu(false); try { window.scrollTo(0, 0); } catch (e) {} }}
              className="flex items-center justify-between w-full"
              style={{ ...fontDisplay, fontSize: 13, letterSpacing: "0.14em", background: "none", border: "none", borderLeft: "3px solid transparent", borderRadius: 10, cursor: "pointer", padding: "11px 12px", color: PAPER, textAlign: "left" }}>
              <span className="uppercase">Back to website</span>
              <ArrowUpRight size={14} color={MUTED} />
            </button>
            <div style={{ borderTop: `1px solid ${LINE}`, margin: "14px 0" }} />
            <button onClick={() => { setShowCoach(true); setShowMenu(false); }} className="flex items-center gap-3 w-full"
              style={{ background: SATIN, border: "none", borderRadius: 12, cursor: "pointer", padding: "11px 12px", textAlign: "left" }}>
              <MessageCircle size={15} color="#fff" />
              <span style={{ ...fontDisplay, fontSize: 12, letterSpacing: "0.12em", color: "#fff" }} className="uppercase">AI Coach</span>
            </button>
            <button onClick={() => { window.open(aiPlatform.url, "_blank"); setShowMenu(false); }} className="flex items-center gap-3 w-full mt-2"
              style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, cursor: "pointer", padding: "11px 12px", textAlign: "left" }}>
              <AiLogo s={15} />
              <span style={{ ...fontDisplay, fontSize: 12, letterSpacing: "0.12em", color: PAPER }} className="uppercase">Ask {aiPlatform.name}</span>
            </button>
            <button onClick={() => { toggleTrainer(); setShowMenu(false); }} className="flex items-center gap-3 w-full mt-2"
              style={{ background: trainerMode ? SATIN : SURFACE2, border: `1px solid ${trainerMode ? RED : LINE}`, borderRadius: 12, cursor: "pointer", padding: "11px 12px", textAlign: "left" }}>
              {trainerMode ? <Unlock size={15} color="#fff" /> : <Lock size={15} color={RED} />}
              <span style={{ ...fontDisplay, fontSize: 12, letterSpacing: "0.12em", color: trainerMode ? "#fff" : PAPER }} className="uppercase">{trainerMode ? "Exit trainer mode" : "Trainer / Trainee sign-in"}</span>
            </button>
            {trainerMode && (
              <button onClick={() => { setShowTrainerPanel(true); setShowMenu(false); }} className="flex items-center gap-3 w-full mt-2"
                style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, cursor: "pointer", padding: "11px 12px", textAlign: "left" }}>
                <Settings size={15} color={RED} />
                <span style={{ ...fontDisplay, fontSize: 12, letterSpacing: "0.12em", color: PAPER }} className="uppercase">Trainer settings</span>
              </button>
            )}
            {session && (
              <button onClick={() => { setShowSettings(true); setShowMenu(false); }} className="flex items-center gap-3 w-full mt-2"
                style={{ background: SURFACE2, border: `1px solid ${LINE}`, borderRadius: 12, cursor: "pointer", padding: "11px 12px", textAlign: "left" }}>
                <Settings size={15} color={MUTED} />
                <span style={{ ...fontDisplay, fontSize: 12, letterSpacing: "0.12em", color: PAPER }} className="uppercase">Settings</span>
              </button>
            )}
            <div style={{ marginTop: "auto", paddingTop: 16 }}>
              <p style={{ ...fontBody, color: MUTED, fontSize: 10.5, margin: 0 }}>pdray / performance · pdperformance.com</p>
            </div>
          </div>
        </div>
      )}

      {/* account menu */}
      {showAccount && session && (
        <div style={{ position: "fixed", top: 60, right: 14, zIndex: 90, background: SURFACE, border: `1px solid ${LINE}`, borderRadius: 12, padding: 14, width: 235 }}>
          <div style={{ ...fontBody, color: PAPER, fontSize: 13, fontWeight: 600 }}>{profile.name?.trim() || "Athlete"}</div>
          <div style={{ ...fontBody, color: MUTED, fontSize: 11, marginBottom: 10 }}>
            {session.provider === "pin" ? `Personal space · ${session.name || "client"}` : `Signed in${session.provider !== "guest" ? ` with ${session.provider === "google" ? "Google" : "Apple"}` : " as guest"}`}
          </div>
          <div className="space-y-2">
            <AvatarChangeButton label={profile.avatar ? "Change photo" : "Set profile photo"}
              onPick={(p) => { setProfile({ ...profile, avatar: p }); }} />
            <Btn variant="ghost" onClick={() => { toggleTrainer(); setShowAccount(false); }} style={{ width: "100%", justifyContent: "center" }}>
              {trainerMode ? <Unlock size={14} /> : <Lock size={14} />} {trainerMode ? "Exit trainer mode" : "Trainer / Trainee sign-in"}
            </Btn>
            <Btn variant="ghost" onClick={() => { setShowSettings(true); setShowAccount(false); }} style={{ width: "100%", justifyContent: "center" }}>
              <Settings size={14} /> Settings
            </Btn>
            <Btn variant="ghost" onClick={() => {
              try { if (localStorage.getItem("pt-web:ns")) { localStorage.removeItem("pt-web:ns"); window.location.reload(); return; } } catch {}
              setSession(null); setShowAccount(false);
            }} style={{ width: "100%", justifyContent: "center" }}>
              Sign out
            </Btn>
          </div>
        </div>
      )}

      {/* content */}
      <main className="px-4 pt-5 mx-auto" style={{ maxWidth: page === "home" && tab === "fuel" ? 980 : 640, paddingBottom: 176, position: "relative", zIndex: 1 }}>
        {!loaded ? (
          <div className="flex items-center gap-2 justify-center pt-16" style={{ ...fontMono, color: MUTED, fontSize: 13 }}>
            <RefreshCw size={14} className="animate-spin" /> loading…
          </div>
        ) : page !== "home" ? (
          <>
            {page === "faq" && <FaqPage onStart={() => setPage("pricing")} />}
            {(page === "pricing" || page === "about") && (
              <>
                <PricingPage plan={plan} setPlan={setPlan} profile={profile} setProfile={setProfile}
                  trainerCfg={trainerCfg} addBooking={addBooking} onStart={() => { setPage("home"); setTab("profile"); }} />
                <footer style={{ marginTop: 36, borderTop: `1px solid ${LINE}`, paddingTop: 18 }}>
                  <p style={{ ...fontBody, color: MUTED, fontSize: 12, lineHeight: 1.6, marginTop: 0 }}>{SEO_DESC}</p>
                  <p style={{ ...fontBody, color: MUTED, fontSize: 11, marginTop: 10 }}>
                    PDray Performance · Online personal training, optional Hyrox/CrossFit-style conditioning, custom workout splits & diet plans
                  </p>
                </footer>
              </>
            )}
          </>
        ) : (
          <div key={tab} className="pd-tabin">
            {tab === "profile" && (
              <>
                <ProfileTab profile={profile} setProfile={setProfile} posts={posts} setPosts={setPosts} />
                <div className="mt-5 space-y-5">
                  <BodyCompCard profile={profile} />
                  <Card style={{ border: trainerMode ? `1.5px dashed ${RED}` : `1px solid ${LINE}` }}>
                    <div className="flex items-center justify-between">
                      <Eyebrow>View</Eyebrow>
                      {trainerMode ? <Unlock size={14} color={RED} /> : <Lock size={14} color={MUTED} />}
                    </div>
                    <p style={{ ...fontBody, color: MUTED, fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
                      {trainerMode
                        ? "You're in trainer view — dashed red cards and trainer controls are visible. Switch to see exactly what clients see."
                        : "You're in trainee view — this is what your clients see. Trainers can unlock their tools with the PIN."}
                    </p>
                    <div className="mt-3">
                      <Btn variant={trainerMode ? "ghost" : "red"} onClick={toggleTrainer}>
                        {trainerMode ? <Lock size={14} /> : <Unlock size={14} />}
                        {trainerMode ? "Switch to trainee view" : "Switch to trainer view"}
                      </Btn>
                    </div>
                  </Card>
                </div>
              </>
            )}
            {tab === "train" && (
              <WorkoutsTab trainerMode={trainerMode} videos={videos} addVideo={addVideo} removeVideo={removeVideo}
                customSplit={customSplit} setCustomSplit={setCustomSplit} profile={profile} snaps={snaps} addSnap={addSnap}
                isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} doneLog={doneLog} setDoneMany={setDoneMany} coachPhone={trainerCfg.phone} />
            )}
            {tab === "fuel" && <DietTab profile={profile} dietPrefs={dietPrefs} setDietPrefs={setDietPrefs} dietPlan={dietPlan} setDietPlan={setDietPlan} snaps={snaps} addSnap={addSnap} isDone={isDone} toggleDone={toggleDone} noteGet={noteGet} noteSet={noteSet} doneLog={doneLog} trainerMode={trainerMode} coachPhone={trainerCfg.phone} />}
            {tab === "track" && (
              <AccountabilityTab commitments={commitments} setCommitments={setCommitments}
                dailyLog={dailyLog} setDailyLog={setDailyLog} profile={profile}
                setProfile={setProfile} progress={progress} setProgress={setProgress} snaps={snaps}
                noteGet={noteGet} noteSet={noteSet} calEvents={calEvents} setCalEvents={setCalEvents} trainerPhone={trainerCfg.phone} />
            )}
            {(tab === "train" || tab === "fuel" || tab === "track") && (
              <div className="mt-5">
                <CheckInCard summary={buildCheckin()} phone={trainerCfg.phone}
                  copyText={buildSection(tab)}
                  copyLabel={tab === "train" ? "Copy my workouts" : tab === "fuel" ? "Copy my meals" : "Copy my commitments"} />
              </div>
            )}
            {tab === "groups" && <GroupsTab profile={profile} posts={posts} setPosts={setPosts} interests={interests} setInterests={setInterests}
              chats={chats} setChats={setChats} registered={registeredPeople} gview={gview} setGview={setGview} />}

            {/* SEO / GEO footer — profile tab only */}
          </div>
        )}
      </main>

      {/* floating Messages button — one tap to Community chats from any tab */}
      {page === "home" && !(tab === "groups" && gview === "chats") && (
        <button onClick={() => { setTab("groups"); setGview("chats"); window.scrollTo({ top: 0 }); }}
          aria-label="Open messages" title="Messages"
          className="active:scale-95"
          style={{ position: "fixed", zIndex: 51, right: "max(16px, calc((100vw - 560px) / 2 + 12px))", bottom: "calc(88px + env(safe-area-inset-bottom))",
            width: 54, height: 54, borderRadius: 99, background: SATIN, border: "none", cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 6px 18px rgba(232,64,47,0.45)", transition: "transform .08s ease" }}>
          <MessageCircle size={24} color="#fff" strokeWidth={2.3} />
        </button>
      )}

      {/* bottom nav — app tabs, home page only */}
      {page === "home" && (
      <nav aria-label="Primary" className="fixed left-0 right-0 flex justify-center"
        style={{ bottom: "calc(10px + env(safe-area-inset-bottom))", zIndex: 50, pointerEvents: "none", padding: "0 10px" }}>
        <div
          className="flex w-full items-center pd-navbar" style={{ maxWidth: 560, pointerEvents: "auto", background: "var(--ink-glass2)", backdropFilter: "blur(14px)", border: `1px solid rgba(232,64,47,0.28)`, borderRadius: 32, padding: "7px 8px", boxShadow: "0 8px 28px rgba(0,0,0,0.45)" }}>
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            const isYou = t.id === "profile" && profile.avatar;
            return (
              <button key={t.id} onClick={() => setTab(t.id)} className="flex-1 flex flex-col items-center pd-navbtn" data-on={active ? "1" : "0"}
                style={{ background: active ? "rgba(232,64,47,0.16)" : "none", border: "none", cursor: "pointer", padding: "7px 2px 6px", minWidth: 0, borderRadius: 24, transition: "background .15s" }}>
                {isYou ? (
                  <span style={{ width: 22, height: 22, borderRadius: 99, overflow: "hidden", border: `1.5px solid ${active ? RED : LINE}`, display: "flex" }}>
                    <img src={profile.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  </span>
                ) : (
                  <Icon size={21} className={active ? "pd-pop" : undefined} color={active ? RED : MUTED} strokeWidth={active ? 2.5 : 2} fill={active ? "rgba(232,64,47,0.22)" : "none"} />
                )}
                <span style={{ ...fontDisplay, fontSize: 9, letterSpacing: "0.06em", fontWeight: active ? 700 : 400, color: active ? RED : MUTED, marginTop: 3, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} className="uppercase">{t.id === "profile" ? "You" : t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
      )}

      {/* AI coach overlay */}
      {showCoach && (
        <div className="fixed inset-0 flex flex-col" style={{ background: INK, zIndex: 70 }}>
          <div className="flex items-center justify-between px-5 py-4" style={{ borderBottom: `1px solid ${LINE}` }}>
            <div className="flex items-center gap-2">
              <MessageCircle size={16} color={RED} />
              <span style={{ ...fontDisplay, color: PAPER, fontSize: 16, letterSpacing: "0.12em" }} className="uppercase">AI Coach</span>
            </div>
            <button onClick={() => setShowCoach(false)} style={{ background: "none", border: `1px solid ${LINE}`, borderRadius: 8, padding: 6, cursor: "pointer" }}>
              <X size={16} color={PAPER} />
            </button>
          </div>
          <div className="flex-1 px-4 py-4 mx-auto w-full" style={{ maxWidth: 640, minHeight: 0 }}>
            <CoachTab profile={profile} dietPrefs={dietPrefs} plan={plan} />
          </div>
        </div>
      )}

      {showTrainerPanel && <TrainerPanel trainerCfg={trainerCfg} setTrainerCfg={setTrainerCfg} onClose={() => setShowTrainerPanel(false)} bookings={bookings} />}
      {showSettings && <SettingsPanel profile={profile} setProfile={setProfile} onClose={() => setShowSettings(false)} />}

      {/* login gate — shown until signed in */}
      {loaded && !session && <LoginGate onSite={() => setShowSite(true)} onLogin={(provider) => setSession({ provider, at: Date.now() })}
        onPin={(pin) => clientPinLogin(pin, trainerCfg.clients)} />}
      </>}
    </div>
  );
}
