import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import axios from 'axios';
import api from '../api/api';

type Props = {
  proofPath: string;
  className?: string;
  children: ReactNode;
};

function getSafeProofFilename(value: string): string {
  const normalized = String(value || '').trim().replace(/\\/g, '/');
  // Supports legacy absolute URLs / Windows paths, but only extracts the file
  // name. Fetch always targets the trusted local API, never an external host.
  const match = normalized.match(/(?:^|\/)uploads\/payment-proofs\/([^/?#]+)(?:[?#].*)?$/i);
  if (!match) throw new Error('Lokasi bukti pembayaran tidak dikenali');
  let filename: string;
  try {
    filename = decodeURIComponent(match[1]);
  } catch {
    throw new Error('Nama file bukti tidak valid');
  }
  if (!/^(?!\.)(?!.*\.\.)[a-z0-9_-][a-z0-9._-]{0,180}\.(?:jpe?g|jfif|png|webp)$/i.test(filename)) {
    throw new Error('Nama file bukti tidak valid');
  }
  return filename;
}

export default function SecurePaymentProofLink({ proofPath, className = '', children }: Props) {
  const [loading, setLoading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  useEffect(() => {
    return () => { if (previewUrl) URL.revokeObjectURL(previewUrl); };
  }, [previewUrl]);

  useEffect(() => {
    if (!previewUrl) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreviewUrl(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewUrl]);

  async function openProof() {
    if (loading) return;
    setError(null);
    setLoading(true);
    const controller = new AbortController();
    pending.current = controller;
    try {
      const filename = getSafeProofFilename(proofPath);
      const response = await api.get<Blob>(`/payment-proofs/${encodeURIComponent(filename)}`, {
        responseType: 'blob',
        signal: controller.signal,
      });
      const contentType = String(response.headers['content-type'] || '').split(';')[0].toLowerCase();
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
        throw new Error('Format gambar bukti tidak didukung');
      }
      const blob = response.data;
      if (!blob || blob.size === 0) throw new Error('File bukti kosong');
      setPreviewUrl(URL.createObjectURL(blob));
    } catch (caught) {
      if (controller.signal.aborted) return;
      if (axios.isAxiosError(caught) && caught.response?.status === 403) {
        setError('Hanya Owner yang dapat membuka bukti pembayaran');
      } else if (axios.isAxiosError(caught) && caught.response?.status === 404) {
        setError('File bukti pembayaran tidak ditemukan');
      } else {
        setError(caught instanceof Error ? caught.message : 'Tidak dapat membuka bukti pembayaran');
      }
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <>
    <button type="button" className={className} onClick={() => void openProof()} disabled={loading}>
      {loading ? 'Membuka bukti...' : children}
    </button>
    {error && <span role="alert" className="mt-1 block text-xs text-rose-500">{error}</span>}
    {previewUrl && createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Bukti pembayaran"
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 p-4"
        onClick={() => setPreviewUrl(null)}
      >
        <div className="relative flex max-h-full max-w-5xl flex-col gap-3" onClick={(event) => event.stopPropagation()}>
          <div className="flex justify-end">
            <button type="button" onClick={() => setPreviewUrl(null)} className="rounded-lg bg-white p-2 text-slate-900" aria-label="Tutup bukti pembayaran">
              <X size={20}/>
            </button>
          </div>
          <img src={previewUrl} alt="Bukti pembayaran" className="max-h-[82vh] max-w-full rounded-lg object-contain" />
        </div>
      </div>, document.body,
    )}
  </>;
}
