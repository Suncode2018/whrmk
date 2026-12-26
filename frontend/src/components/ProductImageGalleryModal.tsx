import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Star,
  Trash2,
  Upload,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { Modal } from './Modal';
import type { Product, ProductImage, ProductImageTag } from '../types';
import { compressImageFile } from '../utils/imageCompress';

const MAX_IMAGES = 10;

const TAG_META: Record<ProductImageTag, { label: string; cls: string }> = {
  PRODUCT: {
    label: 'รูปสินค้า',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  CARTON_LABEL: {
    label: 'ป้ายข้างลัง',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  DETAIL: {
    label: 'รายละเอียดอื่น',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
};

const formatFileSize = (bytes: number): string => {
  if (!bytes) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

interface ManagerPanelProps {
  product: Product;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onChanged?: () => void;
}

export const ProductImageManagerPanel: React.FC<ManagerPanelProps> = ({
  product,
  canCreate,
  canUpdate,
  canDelete,
  onChanged,
}) => {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const [activeIndex, setActiveIndex] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadTag, setUploadTag] = useState<ProductImageTag>('PRODUCT');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadAsPrimary, setUploadAsPrimary] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [editingCaption, setEditingCaption] = useState(false);
  const [draftTag, setDraftTag] = useState<ProductImageTag>('PRODUCT');
  const [draftCaption, setDraftCaption] = useState('');

  const { data: images = [], isLoading } = useQuery<ProductImage[]>({
    queryKey: ['product-images', product.id],
    queryFn: () => apiFetch<ProductImage[]>(`/api/products/${product.id}/images`),
  });

  useEffect(() => {
    if (images.length === 0) {
      setActiveIndex(0);
      setUploadAsPrimary(true);
    } else {
      if (activeIndex >= images.length) {
        setActiveIndex(images.length - 1);
      }
      setUploadAsPrimary(false);
    }
  }, [images.length, activeIndex]);

  const activeImg = images[activeIndex] ?? null;

  useEffect(() => {
    setZoomed(false);
    setConfirmDeleteId(null);
    setEditingCaption(false);
    if (activeImg) {
      setDraftTag(activeImg.tag);
      setDraftCaption(activeImg.caption || '');
    }
  }, [activeImg?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshAll = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['product-images', product.id] });
    void qc.invalidateQueries({ queryKey: ['products'] });
    onChanged?.();
  }, [qc, product.id, onChanged]);

  const uploadMutation = useMutation({
    mutationFn: async (rawFiles: File[]) => {
      const remaining = Math.max(0, MAX_IMAGES - images.length);
      if (remaining === 0) {
        throw new Error(`สินค้านี้เก็บรูปครบ ${MAX_IMAGES} รูปแล้ว`);
      }
      const selected = rawFiles.slice(0, remaining);
      const compressed = await Promise.all(selected.map((f) => compressImageFile(f)));
      const formData = new FormData();
      for (const f of compressed) {
        formData.append('files', f, f.name);
      }
      formData.append('tag', uploadTag);
      if (uploadCaption.trim()) {
        formData.append('caption', uploadCaption.trim());
      }
      formData.append('is_primary', uploadAsPrimary ? 'true' : 'false');
      return apiFetch<ProductImage[]>(`/api/products/${product.id}/images`, {
        method: 'POST',
        body: formData,
      });
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      setUploadCaption('');
      refreshAll();
      if (created.length > 0 && uploadAsPrimary) {
        setActiveIndex(0);
      }
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'อัปโหลดรูปภาพไม่สำเร็จ');
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (args: {
      imageId: number;
      tag?: ProductImageTag;
      caption?: string | null;
      is_primary?: boolean;
    }) => {
      const { imageId, ...body } = args;
      return apiFetch<ProductImage>(`/api/products/${product.id}/images/${imageId}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
    },
    onSuccess: (_, vars) => {
      setErrorMsg(null);
      setEditingCaption(false);
      refreshAll();
      if (vars.is_primary) {
        setActiveIndex(0);
      }
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'อัปเดตข้อมูลรูปภาพไม่สำเร็จ');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (imageId: number) =>
      apiFetch<void>(`/api/products/${product.id}/images/${imageId}`, {
        method: 'DELETE',
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setConfirmDeleteId(null);
      refreshAll();
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'ลบรูปภาพไม่สำเร็จ');
    },
  });

  const handleFiles = useCallback(
    (fileList: FileList | File[] | null) => {
      if (!fileList || !canCreate || uploadMutation.isPending) return;
      const arr = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
      if (arr.length === 0) {
        setErrorMsg('กรุณาเลือกไฟล์รูปภาพ (JPG, PNG หรือ WEBP)');
        return;
      }
      setErrorMsg(null);
      uploadMutation.mutate(arr);
    },
    [canCreate, uploadMutation]
  );

  // Support Ctrl+V paste directly (e.g. from LINE / screenshot)
  useEffect(() => {
    if (!canCreate) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imgFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imgFiles.push(f);
        }
      }
      if (imgFiles.length > 0) {
        e.preventDefault();
        handleFiles(imgFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [canCreate, handleFiles]);

  // Keyboard arrow navigation
  useEffect(() => {
    if (images.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight') {
        setActiveIndex((prev) => (prev + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [images.length]);

  const canUploadMore = canCreate && images.length < MAX_IMAGES;

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/20 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400">
          {errorMsg}
        </div>
      )}

      {/* Main Gallery Preview */}
      {isLoading ? (
        <div className="h-64 rounded-2xl border border-neutral-200/80 dark:border-white/[0.08] flex items-center justify-center text-sm text-neutral-500 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>กำลังโหลดรูปภาพ...</span>
        </div>
      ) : activeImg ? (
        <div className="space-y-3">
          <div className="relative rounded-2xl border border-neutral-200/80 dark:border-white/[0.08] bg-neutral-100/80 dark:bg-[#141414] overflow-hidden">
            {/* Top floating badges */}
            <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5 pointer-events-none">
              {activeImg.is_primary && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-neutral-900/85 text-white dark:bg-white/90 dark:text-neutral-950 backdrop-blur-xs">
                  <Star className="w-3 h-3 fill-current" />
                  <span>รูปหลัก</span>
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-medium backdrop-blur-xs ${
                  TAG_META[activeImg.tag]?.cls || TAG_META.PRODUCT.cls
                }`}
              >
                {TAG_META[activeImg.tag]?.label || activeImg.tag}
              </span>
            </div>

            <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5">
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-neutral-900/70 text-white tabular-nums">
                {activeIndex + 1} / {images.length}
              </span>
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="rounded-lg p-1.5 bg-white/90 hover:bg-white text-neutral-800 shadow-xs dark:bg-neutral-900/85 dark:hover:bg-neutral-900 dark:text-neutral-100 transition-colors"
                title={zoomed ? 'ย่อขนาดปกติ' : 'ซูมอ่านรายละเอียด'}
              >
                {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
              </button>
            </div>

            {/* Image viewport */}
            <div
              className={`w-full h-[400px] sm:h-[500px] ${
                zoomed ? 'overflow-auto cursor-zoom-out' : 'flex items-center justify-center p-4 cursor-zoom-in'
              }`}
              onClick={() => setZoomed((z) => !z)}
            >
              <img
                src={activeImg.url}
                alt={activeImg.caption || product.name}
                className={
                  zoomed
                    ? 'max-w-none w-[200%] h-auto block select-none'
                    : 'max-h-full max-w-full object-contain rounded-lg select-none'
                }
              />
            </div>

            {/* Prev / Next */}
            {images.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="รูปก่อนหน้า"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
                  }}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 rounded-full p-2 bg-white/85 hover:bg-white text-neutral-800 shadow-xs dark:bg-neutral-900/80 dark:hover:bg-neutral-900 dark:text-white transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="รูปถัดไป"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveIndex((prev) => (prev + 1) % images.length);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-2 bg-white/85 hover:bg-white text-neutral-800 shadow-xs dark:bg-neutral-900/80 dark:hover:bg-neutral-900 dark:text-white transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {/* Caption & Action Bar */}
          <div className="rounded-xl border border-neutral-200/80 dark:border-white/[0.08] bg-neutral-50/70 dark:bg-white/[0.02] p-3 flex flex-col gap-2.5">
            {editingCaption ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap gap-1.5">
                  {(['PRODUCT', 'CARTON_LABEL', 'DETAIL'] as ProductImageTag[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setDraftTag(t)}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                        draftTag === t
                          ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                          : 'border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5'
                      }`}
                    >
                      {TAG_META[t].label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    maxLength={120}
                    value={draftCaption}
                    onChange={(e) => setDraftCaption(e.target.value)}
                    placeholder="คำอธิบายสั้น ๆ เช่น ลังละ 3,000 ชิ้น ขนาด 60×120"
                    className="owui-input flex-1 text-xs"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingCaption(false)}
                      className="owui-btn-secondary text-xs py-1.5"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({
                          imageId: activeImg.id,
                          tag: draftTag,
                          caption: draftCaption.trim() || null,
                        })
                      }
                      className="owui-btn-primary text-xs py-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>บันทึก</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="text-xs text-neutral-900 dark:text-neutral-100">
                    {activeImg.caption || (
                      <span className="text-neutral-400">ไม่มีคำอธิบายรูปภาพ</span>
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-neutral-400 tabular-nums mt-0.5">
                    {activeImg.width}×{activeImg.height} px • {formatFileSize(activeImg.file_size)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canUpdate && !activeImg.is_primary && (
                    <button
                      type="button"
                      disabled={updateMutation.isPending}
                      onClick={() =>
                        updateMutation.mutate({ imageId: activeImg.id, is_primary: true })
                      }
                      className="owui-btn-secondary text-xs py-1.5 px-2.5"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>ตั้งเป็นรูปหลัก</span>
                    </button>
                  )}
                  {canUpdate && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftTag(activeImg.tag);
                        setDraftCaption(activeImg.caption || '');
                        setEditingCaption(true);
                      }}
                      className="owui-btn-secondary text-xs py-1.5 px-2.5"
                    >
                      แก้ไขป้าย/คำอธิบาย
                    </button>
                  )}
                  {canDelete &&
                    (confirmDeleteId === activeImg.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="owui-btn-secondary text-xs py-1.5 px-2"
                        >
                          ไม่ลบ
                        </button>
                        <button
                          type="button"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(activeImg.id)}
                          className="inline-flex items-center gap-1 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-medium px-2.5 py-1.5 transition-colors"
                        >
                          ยืนยันลบ
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(activeImg.id)}
                        className="inline-flex items-center gap-1 rounded-xl border border-red-500/25 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-medium px-2.5 py-1.5 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ลบ</span>
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>

          {/* Thumbnail Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {images.map((img, idx) => (
              <button
                key={img.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`relative w-20 h-20 rounded-xl overflow-hidden shrink-0 border-2 transition-all ${
                  idx === activeIndex
                    ? 'border-neutral-900 dark:border-white ring-2 ring-neutral-900/10 dark:ring-white/15'
                    : 'border-neutral-200/80 dark:border-white/[0.08] opacity-75 hover:opacity-100'
                }`}
              >
                <img
                  src={img.thumb_url}
                  alt={img.caption || `${product.sku}-${idx + 1}`}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
                {img.is_primary && (
                  <span className="absolute top-1 left-1 w-4 h-4 rounded-full bg-neutral-900/85 text-white dark:bg-white dark:text-neutral-950 flex items-center justify-center">
                    <Star className="w-2.5 h-2.5 fill-current" />
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="h-44 rounded-2xl border border-dashed border-neutral-300 dark:border-white/15 bg-neutral-50/50 dark:bg-white/[0.01] flex flex-col items-center justify-center text-neutral-500 gap-2">
          <ImagePlus className="w-8 h-8 text-neutral-400" />
          <div className="text-sm">ยังไม่มีรูปภาพสำหรับสินค้านี้</div>
          {!canCreate && (
            <div className="text-xs text-neutral-400">
              ติดต่อผู้ดูแลระบบหากต้องการสิทธิ์เพิ่มรูปภาพสินค้า
            </div>
          )}
        </div>
      )}

      {/* Upload Dropzone */}
      {canUploadMore && (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-2xl border-2 border-dashed p-4 transition-colors space-y-3 ${
            isDragging
              ? 'border-neutral-900 bg-neutral-100 dark:border-white dark:bg-white/[0.06]'
              : 'border-neutral-200 dark:border-white/10 bg-neutral-50/50 dark:bg-white/[0.02]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-medium text-neutral-800 dark:text-neutral-200">
              เพิ่มรูปภาพใหม่ ({images.length}/{MAX_IMAGES})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(['PRODUCT', 'CARTON_LABEL', 'DETAIL'] as ProductImageTag[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setUploadTag(t)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                    uploadTag === t
                      ? 'bg-neutral-900 text-white border-neutral-900 dark:bg-white dark:text-neutral-950 dark:border-white'
                      : 'border-neutral-200 text-neutral-600 hover:bg-neutral-100 dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/5'
                  }`}
                >
                  {TAG_META[t].label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <input
              type="text"
              maxLength={120}
              value={uploadCaption}
              onChange={(e) => setUploadCaption(e.target.value)}
              placeholder="คำอธิบายรูป (ไม่บังคับ) เช่น ลังละ 3,000 ชิ้น ขนาด 60×120"
              className="owui-input flex-1 text-xs"
            />
            {images.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300 whitespace-nowrap cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={uploadAsPrimary}
                  onChange={(e) => setUploadAsPrimary(e.target.checked)}
                  className="rounded"
                />
                <span>ตั้งเป็นรูปหลัก</span>
              </label>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={uploadMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
                className="owui-btn-primary text-xs py-2"
              >
                {uploadMutation.isPending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>{uploadMutation.isPending ? 'กำลังอัปโหลด...' : 'เลือกรูปภาพ'}</span>
              </button>
              <button
                type="button"
                disabled={uploadMutation.isPending}
                onClick={() => cameraInputRef.current?.click()}
                className="owui-btn-secondary text-xs py-2"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>ถ่ายรูป</span>
              </button>
            </div>
            <span className="text-[11px] text-neutral-400">
              ลากวางไฟล์ หรือกด <kbd className="font-mono px-1 py-0.5 rounded bg-neutral-200/80 dark:bg-white/10">Ctrl+V</kbd> วางรูปจาก LINE ได้เลย
            </span>
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      )}

      {canCreate && images.length >= MAX_IMAGES && (
        <div className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3.5 py-2">
          สินค้านี้เก็บรูปภาพครบจำนวนสูงสุด {MAX_IMAGES} รูปแล้ว
        </div>
      )}
    </div>
  );
};

interface GalleryModalProps {
  open: boolean;
  product: Product | null;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export const ProductImageGalleryModal: React.FC<GalleryModalProps> = ({
  open,
  product,
  canCreate,
  canUpdate,
  canDelete,
  onClose,
  onChanged,
}) => {
  return (
    <Modal
      open={open && Boolean(product)}
      onClose={onClose}
      title="รูปภาพสินค้า"
      subtitle={
        product
          ? `${product.sku} · ${product.nickname || product.thai_name || product.name}`
          : undefined
      }
      maxWidth="max-w-4xl"
      footer={
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="owui-btn-secondary">
            ปิด
          </button>
        </div>
      }
    >
      {product && (
        <ProductImageManagerPanel
          product={product}
          canCreate={canCreate}
          canUpdate={canUpdate}
          canDelete={canDelete}
          onChanged={onChanged}
        />
      )}
    </Modal>
  );
};
