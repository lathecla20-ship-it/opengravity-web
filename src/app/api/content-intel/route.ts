import { NextResponse, type NextRequest } from 'next/server';
import { storeGet, storeSet } from '@/lib/cloud-store';

export interface ReferralCampaign {
  id: string;
  line: 'finanzas' | 'ia';
  company: string;
  platform: string;
  officialUrl: string;
  programName: string;
  status: 'activa_verificada' | 'con_condiciones' | 'no_confirmada' | 'finalizada';
  countries: string;
  reward: string;
  conditions: string;
  verifiedAt: string;
  sourceUrl: string;
  monetizationPotential: 'alto' | 'medio' | 'bajo';
}

export interface ReviewOpportunity {
  id: string;
  line: 'finanzas' | 'ia';
  platform: string;
  whatItIs: string;
  problemSolved: string;
  howItWorks: string;
  signupSteps: string;
  usageSummary: string;
  pros: string;
  cons: string;
  monetization: string;
  hasReferral: boolean;
  contentAngles: string;
  createdAt: number;
}

interface ContentIntelStore {
  campaigns: ReferralCampaign[];
  reviews: ReviewOpportunity[];
}

const INTEL_KEY = 'og:content-intel:v1';

export async function GET() {
  const data = await storeGet<ContentIntelStore>(INTEL_KEY, { campaigns: [], reviews: [] });
  return NextResponse.json({ ok: true, ...data });
}

export async function POST(request: NextRequest) {
  const body = (await request.json()) as {
    kind: 'campaign' | 'review';
    item: Partial<ReferralCampaign> & Partial<ReviewOpportunity>;
  };

  const data = await storeGet<ContentIntelStore>(INTEL_KEY, { campaigns: [], reviews: [] });
  const now = Date.now();

  if (body.kind === 'campaign') {
    const campaign: ReferralCampaign = {
      id: `ref_${now}`,
      line: body.item.line === 'ia' ? 'ia' : 'finanzas',
      company: body.item.company || 'Sin especificar',
      platform: body.item.platform || 'Sin especificar',
      officialUrl: body.item.officialUrl || '',
      programName: body.item.programName || 'Programa de referidos',
      status: body.item.status || 'no_confirmada',
      countries: body.item.countries || 'Por verificar',
      reward: body.item.reward || 'Sin confirmar oficialmente',
      conditions: body.item.conditions || '',
      verifiedAt: body.item.verifiedAt || new Date(now).toISOString().slice(0, 10),
      sourceUrl: body.item.sourceUrl || '',
      monetizationPotential: body.item.monetizationPotential || 'medio',
    };
    data.campaigns.unshift(campaign);
    await storeSet(INTEL_KEY, data);
    return NextResponse.json({ ok: true, campaign }, { status: 201 });
  }

  if (body.kind === 'review') {
    const review: ReviewOpportunity = {
      id: `rev_${now}`,
      line: body.item.line === 'finanzas' ? 'finanzas' : 'ia',
      platform: body.item.platform || 'Sin especificar',
      whatItIs: body.item.whatItIs || '',
      problemSolved: body.item.problemSolved || '',
      howItWorks: body.item.howItWorks || '',
      signupSteps: body.item.signupSteps || '',
      usageSummary: body.item.usageSummary || '',
      pros: body.item.pros || '',
      cons: body.item.cons || '',
      monetization: body.item.monetization || '',
      hasReferral: Boolean(body.item.hasReferral),
      contentAngles: body.item.contentAngles || '',
      createdAt: now,
    };
    data.reviews.unshift(review);
    await storeSet(INTEL_KEY, data);
    return NextResponse.json({ ok: true, review }, { status: 201 });
  }

  return NextResponse.json({ error: 'kind inválido (campaign | review)' }, { status: 400 });
}
