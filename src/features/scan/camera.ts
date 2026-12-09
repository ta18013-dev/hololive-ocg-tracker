// 相機：依裝置能力取得最高解析度、變焦、補光燈、全解析度拍照（掃描規劃 4.1）

/** 擴充的相機能力（各瀏覽器支援度不同，皆為選用） */
interface ExtCapabilities extends MediaTrackCapabilities {
  zoom?: { min: number; max: number; step?: number };
  torch?: boolean;
}

export interface CameraInfo {
  width: number;
  height: number;
  zoom?: { min: number; max: number; step: number };
  torch: boolean;
  /** 是否支援 ImageCapture.takePhoto()（全解析度照片） */
  photo: boolean;
}

export interface Camera {
  stream: MediaStream;
  track: MediaStreamTrack;
  info: CameraInfo;
  setZoom(z: number): Promise<void>;
  setTorch(on: boolean): Promise<void>;
  /** 全解析度照片；不支援時回傳 null */
  takePhoto(): Promise<ImageBitmap | null>;
  stop(): void;
}

const SIZES: [number, number][] = [
  [3840, 2160],
  [2560, 1440],
  [1920, 1080]
];

/** 開啟後鏡頭：先依相機能力要求最高解析度，失敗時依序降級 */
export async function openCamera(): Promise<Camera> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('此瀏覽器不支援相機（需要 https 與 Chrome）');
  let stream: MediaStream | null = null;
  let lastErr: unknown;
  for (const [w, h] of SIZES) {
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: w }, height: { ideal: h } }
      });
      break;
    } catch (e) {
      lastErr = e;
      if ((e as DOMException)?.name === 'NotAllowedError') throw e;
    }
  }
  if (!stream) throw lastErr ?? new Error('無法開啟相機');
  const track = stream.getVideoTracks()[0];
  // 依相機能力再提高解析度（部分裝置第一次只給預設值）
  const caps = (track.getCapabilities?.() ?? {}) as ExtCapabilities;
  try {
    if (caps.width?.max && caps.height?.max) {
      await track.applyConstraints({ width: { ideal: caps.width.max }, height: { ideal: caps.height.max } });
    }
  } catch {
    /* 不支援時沿用目前解析度 */
  }
  const s = track.getSettings();
  const ImageCaptureCtor = (globalThis as unknown as { ImageCapture?: new (t: MediaStreamTrack) => { takePhoto(): Promise<Blob> } }).ImageCapture;
  const imageCapture = ImageCaptureCtor ? new ImageCaptureCtor(track) : null;
  const info: CameraInfo = {
    width: s.width ?? 0,
    height: s.height ?? 0,
    ...(caps.zoom && caps.zoom.max > caps.zoom.min ? { zoom: { min: caps.zoom.min, max: caps.zoom.max, step: caps.zoom.step || 0.1 } } : {}),
    torch: Boolean(caps.torch),
    photo: Boolean(imageCapture)
  };
  return {
    stream,
    track,
    info,
    async setZoom(z) {
      if (!info.zoom) return;
      const zoom = Math.min(info.zoom.max, Math.max(info.zoom.min, z));
      await track.applyConstraints({ advanced: [{ zoom } as MediaTrackConstraintSet] });
    },
    async setTorch(on) {
      if (!info.torch) return;
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
    },
    async takePhoto() {
      if (!imageCapture) return null;
      try {
        return await createImageBitmap(await imageCapture.takePhoto());
      } catch {
        return null;
      }
    },
    stop() {
      stream?.getTracks().forEach((t) => t.stop());
    }
  };
}
