"use client";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
const STORAGE_KEY = "study-engine-theme";
export default function ThemeToggle() {
 const [dark,setDark]=useState(false);
 const [ready,setReady]=useState(false);
 useEffect(()=>{
  try { const useDark=localStorage.getItem(STORAGE_KEY)==="dark"; document.documentElement.classList.toggle("dark",useDark); setDark(useDark); }
  catch { document.documentElement.classList.remove("dark"); setDark(false); }
  setReady(true);
 },[]);
 const toggle=()=>{
  const next=!dark; setDark(next); document.documentElement.classList.toggle("dark",next);
  try { localStorage.setItem(STORAGE_KEY,next?"dark":"light"); } catch {}
 };
 if(!ready)return null;
 return <button type="button" onClick={toggle} aria-label={dark?"Switch to light mode":"Switch to dark mode"} title={dark?"Switch to light mode":"Switch to dark mode"} className="st-theme-toggle">
  {dark?<Sun size={17} aria-hidden="true"/>:<Moon size={17} aria-hidden="true"/>}<span>{dark?"Light":"Dark"}</span>
 </button>;
}