# AttendEdge — Project Overview

## 1. Introduction
**AttendEdge** is a full-stack Smart Attendance Management System designed for Electronics Engineering education (supporting 63 students, `25EV001` through `25EV063`, across Semesters 1–8). It combines embedded optical hardware (**AI-Thinker ESP32-CAM** with **GC2145 / OV2640** camera sensor), a **Node.js HTTPS Camera Gateway**, a **React + TypeScript** web application with an in-browser **Code 128** barcode decoder, and a **Supabase PostgreSQL + Edge Functions** cloud backend.

## 2. Problem Statement
Manual classroom roll-call is time-consuming, prone to proxy attendance, and difficult to audit across semesters, working-day overrides, and strict attendance windows. Off-the-shelf biometric or proprietary scanners are expensive and do not integrate easily with academic calendars or digital hardware courses.

## 3. Proposed Solution
AttendEdge provides an end-to-end, low-cost optical barcode attendance pipeline:
1. Students present their **Code 128** roll-number ID card (`25EV001`–`25EV063`) to the **ESP32-CAM** (or **Laptop Webcam** / **Image Upload** fallback).
2. On local Wi-Fi, the web app connects directly to the ESP32-CAM HTTP endpoints (`/health`, `/capture`, `:81/stream`). When deployed over HTTPS (Vercel), it connects through the **Camera Gateway** (`camera-gateway`) exposed via a **Cloudflare Tunnel**.
3. The browser-side **Code 128 Decoder** (`webBarcodeDecoder.ts`) extracts and verifies the roll number (Mod-103 checksum), enforces per-student cooldown, validates the student roster and attendance time window (`Asia/Kolkata`), and records attendance atomically in **Supabase PostgreSQL**.

## 4. Key Objectives
- Provide a fast, reliable, zero-proxy-friendly **Code 128** attendance workflow.
- Support **multiple image sources** (ESP32-CAM Live Stream, Laptop Webcam, Image Upload) through one shared verification pipeline.
- Maintain **strict academic integrity**: 8 independent semesters, working-day/holiday calendar overrides with immutable audit logs, and Row Level Security (RLS).
- Enable seamless **local HTTP** development and **HTTPS** cloud deployment without modifying ESP32-CAM firmware.
