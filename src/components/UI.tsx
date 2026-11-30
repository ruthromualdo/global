import React from 'react';
import {
  CheckCircle2,
  Info,
  X,
  AlertCircle,
} from 'lucide-react';
import { MissionCategory, MissionStatus } from '../types';
import { useAppStore } from '../hooks/useAppStore';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useAppStore();

  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-3 sm:top-4 inset-x-3 sm:inset-x-auto sm:right-4 z-50 flex flex-col gap-2.5 sm:max-w-sm w-auto sm:w-full pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto rounded-2xl p-3.5 sm:p-4 border shadow-lg transition-all flex items-start gap-3 ${
            toast.type === 'success'
              ? 'bg-white border-tutu-blue text-tutu-light'
              : toast.type === 'error'
              ? 'bg-white border-red-400 text-tutu-light'
              : 'bg-white border-tutu-lime/50 text-tutu-light'
          }`}
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-5 h-5 text-tutu-blue shrink-0 mt-0.5" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
          )}
          {toast.type === 'info' && (
            <Info className="w-5 h-5 text-tutu-lime shrink-0 mt-0.5" />
          )}
          <div className="flex-1 min-w-0">
            <p className="font-display font-bold text-sm sm:text-base text-tutu-light break-words">
              {toast.title}
            </p>
            <p className="text-sm text-tutu-muted mt-0.5 leading-relaxed break-words">
              {toast.message}
            </p>
          </div>
          <button
            onClick={() => dismissToast(toast.id)}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-tutu-muted hover:text-tutu-light -mr-2 -mt-2 rounded-xl shrink-0 transition-colors"
            aria-label="Fechar aviso"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const MissionStatusBadge: React.FC<{ status: MissionStatus }> = ({ status }) => {
  const styles: Record<MissionStatus, string> = {
    Concluída: 'bg-[#E6F7EF] text-[#1D7A52] border border-[#B5E5CF] font-semibold',
    Disponível: 'bg-[#ECEBFE] text-[#5B4FE0] border border-[#D2CEFA] font-semibold',
    'Em andamento': 'bg-[#7266E8] text-white font-semibold shadow-sm',
    'Aguardando validação': 'bg-[#F5EBFB] text-[#8A3FB8] border border-[#E2C6F5] font-medium',
    Bloqueada: 'bg-[#F0F1F8] text-[#7D7C9A] border border-[#E1E3F0]',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs tracking-wide whitespace-nowrap ${styles[status]}`}
    >
      {status}
    </span>
  );
};

export const CategoryPill: React.FC<{ category: MissionCategory }> = ({ category }) => {
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-lg text-xs font-medium bg-[#ECEEFB] text-[#534B9E] border border-[#DADDF5] whitespace-nowrap">
      {category}
    </span>
  );
};

export const SimulatedQRMatrix: React.FC<{ code: string; size?: number }> = ({
  code,
  size = 136,
}) => {
  const seed = code.split('').reduce((acc, ch, i) => acc + ch.charCodeAt(0) * (i + 1), 0);
  const cells = Array.from({ length: 49 }, (_, idx) => {
    const row = Math.floor(idx / 7);
    const col = idx % 7;
    if ((row < 2 && col < 2) || (row < 2 && col > 4) || (row > 4 && col < 2)) {
      return true;
    }
    return (seed + idx * 17 + row * 13 + col * 7) % 3 !== 0;
  });

  return (
    <div
      style={{ width: size, height: size, maxWidth: '100%' }}
      className="bg-[#FFFFFF] p-3 rounded-2xl border border-[#D9DCF0] inline-flex flex-col justify-between shrink-0 aspect-square shadow-sm"
      title={`Representação demonstrativa QR: ${code}`}
    >
      <div className="grid grid-cols-7 gap-1 w-full h-full">
        {cells.map((filled, idx) => (
          <div
            key={idx}
            className={`rounded-[2px] ${filled ? 'bg-[#1E1B3A]' : 'bg-transparent'}`}
          />
        ))}
      </div>
    </div>
  );
};
