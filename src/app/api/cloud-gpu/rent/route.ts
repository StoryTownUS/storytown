/* POST /api/cloud-gpu/rent — rent ONE Storytown GPU pod on the user's own RunPod account (Settings → Cloud GPU →
   "Rent a cloud GPU", and the AD's rentCloudGpu). One short step: refusals before any spend, then create.
   Answers { ok, pod: { podId, url, token, gpu, costPerHr, maxHours, profile, rentedAt } }; the browser polls /status
   and the pod's own gate. The token goes ONLY to this user's browser (it becomes Settings → Cloud GPU's token). */
import { NextRequest, NextResponse } from 'next/server';
import { rentPod, DEFAULT_GPU, type GpuProfile } from '@/lib/cloud-gpu/runpod';
import { DEFAULT_HF_SECRET_NAME, DEFAULT_POD_DISK_GB, TRAIN_POD_DISK_GB } from '@/lib/cloud-gpu/providers';
import { gpuKeyFromBag, failResponse } from '../_shared';

export const dynamic = 'force-dynamic';
export const maxDuration = 60; // a disk read-back that fails stops the pod and reads back "gone"

export async function POST(req: NextRequest) {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return NextResponse.json({ ok: false, kind: 'bad-input', reason: 'Bad request body.' }, { status: 400 }); }
    const key = await gpuKeyFromBag(req, body);
    if (key instanceof NextResponse) return key;
    const origin = req.headers.get('origin') ?? new URL(req.url).origin; // the pod's gate accepts calls from this app only
    try {
        const pod = await rentPod(key, {
            maxPricePerHour: Number(body.maxPricePerHour), maxHours: Number(body.maxHours),
            gpu: typeof body.gpu === 'string' && body.gpu ? body.gpu : DEFAULT_GPU,
            profile: (body.profile === undefined ? 'render' : String(body.profile)) as GpuProfile, // render | train — rentPod refuses anything else
            hfSecretName: typeof body.hfSecretName === 'string' && body.hfSecretName.trim() ? body.hfSecretName.trim() : DEFAULT_HF_SECRET_NAME,
            origins: [origin],
            diskGb: body.diskGb === undefined ? (body.profile === 'train' ? TRAIN_POD_DISK_GB : DEFAULT_POD_DISK_GB) : Number(body.diskGb), // too small → refused in rentPod (per profile)
        });
        return NextResponse.json({ ok: true, pod });
    } catch (e) {
        return failResponse(e);
    }
}
