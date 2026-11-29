import React, { useState } from "react";
import { Eye, EyeOff, CheckCircle2, AlertTriangle } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../services/supabaseClient";

interface LoginPageProps {
  onLoginSuccess: (user: { id: string; email: string; fullName: string; role: string; isDemo?: boolean }) => void;
  onToast: (msg: string, type: "ok" | "warn" | "bad" | "info") => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLoginSuccess, onToast }) => {
  const [email, setEmail] = useState(isSupabaseConfigured ? "" : "faculty@rmkcet.ac.in");
  const [password, setPassword] = useState(isSupabaseConfigured ? "" : "faculty123");
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    setLoading(true);

    if (isSupabaseConfigured) {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) {
          setErrorMsg(error.message);
          setLoading(false);
          return;
        }

        if (data.user) {
          onLoginSuccess({
            id: data.user.id,
            email: data.user.email || email,
            fullName: data.user.user_metadata?.full_name || "Faculty",
            role: "faculty",
            isDemo: false,
          });
          onToast(`Welcome back, ${data.user.email}!`, "ok");
        }
      } catch (err: any) {
        setErrorMsg(err.message);
      } finally {
        setLoading(false);
      }
    } else {
      // Demo / Local Sandbox login
      if (email && password) {
        onLoginSuccess({
          id: "demo-faculty-01",
          email: email.trim(),
          fullName: "Faculty (Electronics Engineering)",
          role: "faculty",
          isDemo: true,
        });
        onToast("Signed in under Local Demo Sandbox.", "info");
      } else {
        setErrorMsg("Please provide email and password.");
      }
      setLoading(false);
    }
  };

  const handleFillDemo = () => {
    setEmail("faculty@rmkcet.ac.in");
    setPassword("faculty123");
  };

  const handleLaunchDemoSandbox = () => {
    onLoginSuccess({
      id: "demo-faculty-sandbox",
      email: "faculty@rmkcet.ac.in",
      fullName: "Faculty (Demo Mode)",
      role: "faculty",
      isDemo: true,
    });
    onToast("Launched Offline Demo Sandbox.", "warn");
  };

  return (
    <div className="login-wrap">
      <div className="login">
        <div className="row" style={{ justifyContent: "center", marginBottom: "18px", flexWrap: "nowrap" }}>
          <svg className="logo" style={{ width: "42px", height: "42px" }} viewBox="0 0 40 40">
            <rect width="40" height="40" rx="11" fill="#505BD4"></rect>
            <path d="M11 12.5h12M11 20h8M11 27.5h12" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".55"></path>
            <path d="M21 21.5l4.6 4.6L33 17" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" fill="none"></path>
          </svg>
          <div>
            <b style={{ fontSize: "24px", letterSpacing: "-.02em" }}>AttendEdge</b>
            <div className="muted small">Smart Attendance Management · Supabase Backend</div>
          </div>
        </div>

        <section className="card">
          <h1 style={{ fontSize: "22px", marginBottom: "4px" }}>Faculty Sign In</h1>
          <p className="muted small" style={{ marginBottom: "14px" }}>
            Authorized faculty access only. Students present their ID card to the ESP32-CAM scanner.
          </p>

          {isSupabaseConfigured ? (
            <div className="notice" style={{ marginBottom: "16px", background: "#EBFDF5", borderColor: "#A7F3D0", color: "#065F46" }}>
              <CheckCircle2 size={18} />
              <div>
                <strong>Supabase Production Mode:</strong> Sign in with your registered faculty email and password. Protected by Row Level Security.
              </div>
            </div>
          ) : (
            <div className="notice" style={{ marginBottom: "16px", background: "#FFF9ED", borderColor: "#F8DCA6", color: "#92540D" }}>
              <AlertTriangle size={18} />
              <div>
                <strong>Local Demo Sandbox:</strong> Connect Supabase credentials in <code>.env</code> for full cloud deployment. You can test immediately using demo credentials.
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="stack">
            <div className="field">
              <label htmlFor="lu">
                {isSupabaseConfigured ? "Faculty Institutional Email" : "Faculty Username or Email"}
              </label>
              <input
                id="lu"
                className="input"
                type="email"
                placeholder="faculty@rmkcet.ac.in"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="lp">Password</label>
              <div className="pw">
                <input
                  id="lp"
                  className="input"
                  type={showPassword ? "text" : "password"}
                  placeholder="••••••••"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>

            {errorMsg && <div className="err" role="alert">{errorMsg}</div>}

            <button
              className="btn btn-primary"
              type="submit"
              style={{ width: "100%" }}
              disabled={loading}
            >
              {loading
                ? "Verifying credentials..."
                : isSupabaseConfigured
                ? "Sign In with Supabase"
                : "Sign In (Local Demo)"}
            </button>

            {!isSupabaseConfigured && (
              <button
                className="btn"
                type="button"
                style={{ width: "100%" }}
                onClick={handleFillDemo}
              >
                Fill Demo Credentials
              </button>
            )}

            <div style={{ textAlign: "center", marginTop: "12px", paddingTop: "12px", borderTop: "1px dashed var(--line)" }}>
              <div className="muted small" style={{ marginBottom: "8px" }}>
                Testing offline in lab without Supabase credentials?
              </div>
              <button
                className="btn btn-sm"
                type="button"
                style={{ width: "100%" }}
                onClick={handleLaunchDemoSandbox}
              >
                Launch Offline Demo Sandbox
              </button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
