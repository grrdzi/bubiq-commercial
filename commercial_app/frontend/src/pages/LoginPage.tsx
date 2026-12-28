import "./studio-final.css";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  User,
} from "lucide-react";

import api from "../api/api";
import { useAuthStore } from "../store/authStore";

export default function LoginPage() {
  const setAuth = useAuthStore((state) => state.setAuth);
  const navigate = useNavigate();
  const location = useLocation();
  const usernameInputRef = useRef<HTMLInputElement | null>(null);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  useEffect(() => {
    const focusTimer = window.setTimeout(() => {
      usernameInputRef.current?.focus();
    }, 80);

    return () => window.clearTimeout(focusTimer);
  }, [location.key]);

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    const cleanUsername = username.trim();

    if (!cleanUsername || !password) {
      setError("Username dan password wajib diisi.");
      return;
    }

    try {
      setLoading(true);
      setError("");

      const response = await api.post("/auth/login", {
        username: cleanUsername,
        password,
      });

      setAuth(response.data.token, response.data.user);
      navigate("/", { replace: true });
    } catch (error) {
      const message =
        error && typeof error === "object" && "response" in error
          ? (
              error as {
                response?: {
                  data?: {
                    message?: string;
                  };
                };
              }
            ).response?.data?.message || "Username atau password salah"
          : "Username atau password salah";

      setError(message);
      setPassword("");
      window.setTimeout(() => {
        usernameInputRef.current?.focus();
      }, 50);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="studio-final-auth live7-login forma-login">
      <div className="forma-login-brand">
        <div className="forma-wordmark">bubiq<span>.</span></div>
        <div className="forma-login-message">
          <h1>Kelola toko.<br />Lebih mudah.</h1>
          <p>Penjualan, stok, dan keuangan dalam satu ruang kerja.</p>
        </div>
        <div className="forma-login-shapes" aria-hidden="true"><i /><i /><i /></div>
        <span className="forma-login-caption">Bubiq Commercial</span>
      </div>
      <section aria-label="Masuk ke Bubiq" className="forma-login-panel">
        <div className="forma-login-form">
          <h2>Selamat datang</h2>
          <p>Masuk untuk melanjutkan pekerjaan Anda.</p>
          {error && <div role="alert" className="forma-login-error">{error}</div>}
          <form onSubmit={handleLogin} noValidate>
            <label>Username
              <div className="forma-login-field"><User size={18} /><input ref={usernameInputRef} name="bubiq_login_username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Masukkan username" /></div>
            </label>
            <label>Password
              <div className="forma-login-field"><Lock size={18} /><input name="bubiq_login_password" autoComplete="current-password" type={showPassword ? "text" : "password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Masukkan password" /><button type="button" onClick={() => setShowPassword((current) => !current)} aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}>{showPassword ? <EyeOff size={18} /> : <Eye size={18}/>}</button></div>
            </label>
            <button className="forma-login-submit" type="submit" disabled={loading}>{loading ? "Memproses..." : "Masuk ke Bubiq"} {!loading && <ArrowRight size={19}/>}</button>
          </form>
        </div>
      </section>
    </main>
  );
}
