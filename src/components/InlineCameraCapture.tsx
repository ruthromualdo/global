import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Camera, CheckCircle2, RefreshCw, RotateCcw, X } from 'lucide-react';

interface InlineCameraCaptureProps {
  onConfirmPhoto: (file: File) => void;
  onCancel: () => void;
}

export const InlineCameraCapture: React.FC<InlineCameraCaptureProps> = ({
  onConfirmPhoto,
  onCancel,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraState, setCameraState] = useState<'loading' | 'live' | 'captured' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [capturedFile, setCapturedFile] = useState<File | null>(null);
  const [capturedPreviewUrl, setCapturedPreviewUrl] = useState<string | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopStream();
      setCameraState('loading');
      setErrorMessage(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        setCameraState('error');
        setErrorMessage(
          'Não foi possível acessar sua câmera. Você pode enviar uma imagem do dispositivo.'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1600 },
              height: { ideal: 1200 },
            },
            audio: false,
          });
        } catch {
          // Fallback genérico caso o dispositivo não suporte facingMode específico
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        setCameraState('live');

        // Aguarda próximo frame para garantir que o elemento <video> esteja montado
        requestAnimationFrame(() => {
          if (videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            void videoRef.current.play().catch(() => {
              // Autoplay já tratado com playsInline + muted
            });
          }
        });
      } catch {
        setCameraState('error');
        setErrorMessage(
          'Não foi possível acessar sua câmera. Você pode enviar uma imagem do dispositivo.'
        );
      }
    },
    [stopStream]
  );

  useEffect(() => {
    void startCamera(facingMode);
    return () => {
      stopStream();
    };
  }, [facingMode, startCamera, stopStream]);

  useEffect(() => {
    return () => {
      if (capturedPreviewUrl) {
        URL.revokeObjectURL(capturedPreviewUrl);
      }
    };
  }, [capturedPreviewUrl]);

  const handleCapturePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraState('error');
      setErrorMessage(
        'Não foi possível capturar a imagem agora. Você pode tentar novamente ou enviar um arquivo do dispositivo.'
      );
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCameraState('error');
      setErrorMessage(
        'Não foi possível processar a imagem capturada. Você pode enviar uma imagem do dispositivo.'
      );
      return;
    }

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraState('error');
          setErrorMessage(
            'Não foi possível gerar a foto. Tente novamente ou envie uma imagem do dispositivo.'
          );
          return;
        }
        const file = new File([blob], `camera-evidencia-${Date.now()}.jpg`, {
          type: 'image/jpeg',
          lastModified: Date.now(),
        });

        stopStream();
        if (capturedPreviewUrl) {
          URL.revokeObjectURL(capturedPreviewUrl);
        }
        const url = URL.createObjectURL(file);
        setCapturedFile(file);
        setCapturedPreviewUrl(url);
        setCameraState('captured');
      },
      'image/jpeg',
      0.85
    );
  };

  const handleRetake = () => {
    if (capturedPreviewUrl) {
      URL.revokeObjectURL(capturedPreviewUrl);
      setCapturedPreviewUrl(null);
    }
    setCapturedFile(null);
    void startCamera(facingMode);
  };

  const handleConfirm = () => {
    if (!capturedFile) return;
    stopStream();
    onConfirmPhoto(capturedFile);
  };

  const handleClose = () => {
    stopStream();
    onCancel();
  };

  return (
    <div className="p-4 rounded-2xl bg-tutu-dark border border-tutu-lime/40 space-y-3.5 transition-all">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-tutu-light">
          <Camera className="w-4 h-4 text-tutu-lime shrink-0" />
          <span>
            {cameraState === 'captured' ? 'Prévia da Foto Capturada' : 'Câmera da Missão'}
          </span>
        </div>
        <button
          type="button"
          onClick={handleClose}
          className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-tutu-secondary hover:bg-tutu-lime/15 text-tutu-light text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
          aria-label="Fechar câmera"
        >
          <X className="w-4 h-4 shrink-0" />
          <span>Fechar</span>
        </button>
      </div>

      {cameraState === 'error' && (
        <div className="p-4 alert-warning space-y-3">
          <div className="flex items-start gap-2.5 text-sm sm:text-base">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-amber-700" />
            <p className="leading-relaxed">
              {errorMessage ||
                'Não foi possível acessar sua câmera. Você pode enviar uma imagem do dispositivo.'}
            </p>
          </div>
          <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void startCamera(facingMode)}
              className="min-h-[48px] px-4 py-2.5 rounded-xl btn-tutu-outline text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Tentar novamente</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[48px] px-4 py-2.5 rounded-xl btn-tutu-lime text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <span>Enviar arquivo do dispositivo</span>
            </button>
          </div>
        </div>
      )}

      {cameraState === 'loading' && (
        <div className="aspect-[4/3] w-full rounded-xl bg-tutu-secondary/40 border border-tutu-secondary flex flex-col items-center justify-center gap-2 text-xs sm:text-sm text-tutu-muted">
          <Camera className="w-6 h-6 text-tutu-lime animate-pulse" />
          <span>Abrindo câmera...</span>
        </div>
      )}

      {cameraState === 'live' && (
        <div className="space-y-3">
          <div className="relative rounded-xl overflow-hidden bg-black border border-tutu-secondary aspect-[4/3] max-h-80 w-full flex items-center justify-center">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={() =>
                setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
              }
              className="min-h-[46px] px-4 py-2.5 rounded-xl btn-tutu-outline text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              <span>
                {facingMode === 'environment' ? 'Usar câmera frontal' : 'Usar câmera traseira'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleCapturePhoto}
              className="min-h-[48px] flex-1 sm:flex-initial px-6 py-2.5 rounded-xl btn-tutu-lime text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span>Tirar Foto</span>
            </button>
          </div>
        </div>
      )}

      {cameraState === 'captured' && capturedPreviewUrl && (
        <div className="space-y-3">
          <div className="p-2.5 rounded-xl bg-tutu-blue/15 border border-tutu-blue/35 text-xs sm:text-sm text-tutu-light flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-tutu-blue shrink-0" />
            <span>Foto capturada! Você pode utilizá-la ou tirar outra.</span>
          </div>

          <div className="rounded-xl overflow-hidden border border-tutu-secondary bg-tutu-secondary/20 max-h-80 flex items-center justify-center">
            <img
              src={capturedPreviewUrl}
              alt="Prévia da foto capturada"
              className="max-h-80 w-auto object-contain"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleRetake}
              className="min-h-[46px] px-4 py-2.5 rounded-xl btn-tutu-outline text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>Repetir foto</span>
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="min-h-[46px] px-5 py-2.5 rounded-xl btn-tutu-lime text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Usar esta foto</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
