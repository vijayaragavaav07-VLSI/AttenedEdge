import React from "react";
import { CheckCircle2, AlertTriangle, AlertCircle, Info } from "lucide-react";

export interface ToastItem {
  id: string;
  type: "ok" | "warn" | "bad" | "info";
  message: string;
}

interface ToastsProps {
  toasts: ToastItem[];
}

export const Toasts: React.FC<ToastsProps> = ({ toasts }) => {
  return (
    <div id="toasts" aria-live="polite">
      {toasts.map((t) => {
        let Icon = CheckCircle2;
        if (t.type === "warn") Icon = AlertTriangle;
        if (t.type === "bad") Icon = AlertCircle;
        if (t.type === "info") Icon = Info;

        return (
          <div key={t.id} className={`toast ${t.type}`} role={t.type === "bad" ? "alert" : "status"}>
            <Icon size={18} />
            <div>{t.message}</div>
          </div>
        );
      })}
    </div>
  );
};
