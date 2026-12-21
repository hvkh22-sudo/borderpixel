/**
 * Privacy-conscious analytics. Events carry only enums, counts and durations:
 * never script text, transcripts, audio, video or personal data. The event
 * union is the allow-list — anything else does not compile.
 *
 * No provider is wired yet: choosing one (and its privacy-label impact) needs
 * founder approval. Until then events go to a sink that is a no-op in release.
 * Funnel steps and the events that measure them: docs/business/funnel-events.md.
 */
import type { StudioTool } from '../features/ai-script-studio/studio';
import type { RecordingErrorCode } from '../features/recording/recordingMachine';
import type { SpeechErrorCode } from '../features/voice-follow/voiceFollowController';
import type { TranscriptionErrorCode } from './transcription';

/** First-take guidance progress (milestones and dismissals; enums only, never content). */
export type FirstRunStep =
  | 'script_created'
  | 'take_recorded'
  | 'exported'
  | 'checklist_hidden'
  | 'setup_tip_dismissed'
  | 'take_tip_dismissed'
  | 'upgrade_moment_shown'
  | 'upgrade_moment_opened'
  | 'upgrade_moment_dismissed';

/** Paywall entry points that are tracked by name; anything else is tracked as `general`. */
export type PaywallTrigger = 'voiceFollow' | 'captionStyle' | 'captionWordHighlight' | 'firstExport' | 'general';

/** System permissions the app asks for in-app. */
export type PermissionKind = 'camera' | 'microphone' | 'speech' | 'photos';

export type AnalyticsEvent =
  | { name: 'app_open' }
  | { name: 'onboarding_completed' }
  | { name: 'first_run_step'; step: FirstRunStep }
  | { name: 'script_created'; source: 'blank' | 'paste' | 'file' | 'template' | 'ai' | 'sample' | 'library' }
  | { name: 'recording_started'; mode: 'manual' | 'timed' | 'voice' }
  | { name: 'recording_completed'; mode: 'manual' | 'timed' | 'voice'; durationSec: number }
  | { name: 'recording_failed'; code: RecordingErrorCode | 'recorder_error' }
  | { name: 'export_completed'; captions: boolean; kind: 'video' | 'srt'; destination: 'photos' | 'share' }
  /** The answer to a system permission prompt the app just showed (not emitted when already granted). */
  | { name: 'permission_result'; permission: PermissionKind; granted: boolean }
  | { name: 'voice_follow_started' }
  /** A free user's take used one of the free Voice Follow takes; `remaining` is what is left after it. */
  | { name: 'voice_follow_trial_used'; remaining: number }
  /** A free user with no free Voice Follow takes left asked for Voice Follow and was sent to the paywall. */
  | { name: 'voice_follow_gate_hit'; screen: 'prepare' | 'record' }
  | { name: 'voice_follow_failed'; code: SpeechErrorCode }
  | { name: 'captions_generated'; words: number; durationSec: number }
  | { name: 'captions_failed'; code: TranscriptionErrorCode }
  | { name: 'ai_request'; tool: StudioTool; ok: boolean }
  | { name: 'ai_output_reported'; tool: StudioTool }
  | { name: 'paywall_viewed'; trigger: PaywallTrigger }
  /** The paywall closed without a purchase, a restore that found Pro, or Pro arriving while it was open. */
  | { name: 'paywall_dismissed'; trigger: PaywallTrigger }
  | { name: 'purchase_started'; product: 'monthly' | 'annual' | 'lifetime' }
  | { name: 'purchase_failed'; product: 'monthly' | 'annual' | 'lifetime'; reason: 'cancelled' | 'pending' | 'not_allowed' | 'error' }
  | { name: 'purchase_completed'; product: 'monthly' | 'annual' | 'lifetime' | 'credits' }
  | { name: 'purchase_restored'; found: boolean }
  | { name: 'review_prompt_requested' };

/**
 * Events that measure a step of the launch funnel (docs/business/funnel-events.md). A test fails when
 * one of them is no longer emitted anywhere in `src`.
 */
export const FUNNEL_EVENTS = [
  'app_open',
  'onboarding_completed',
  'script_created',
  'first_run_step',
  'permission_result',
  'recording_started',
  'recording_completed',
  'voice_follow_started',
  'voice_follow_trial_used',
  'voice_follow_gate_hit',
  'export_completed',
  'paywall_viewed',
  'paywall_dismissed',
  'purchase_started',
  'purchase_failed',
  'purchase_completed',
  'purchase_restored',
] as const satisfies readonly AnalyticsEvent['name'][];

type Sink = (e: AnalyticsEvent & { t: number }) => void;

let sink: Sink = (e) => {
  if (__DEV__) console.log('[analytics]', e.name, e);
};

export function setAnalyticsSink(next: Sink): void {
  sink = next;
}

// Off until settings load: the default (and a failed settings read) is opted out.
let enabled = false;
export function setAnalyticsEnabled(v: boolean): void {
  enabled = v;
}

export function track(e: AnalyticsEvent): void {
  if (!enabled) return;
  try {
    sink({ ...e, t: Date.now() });
  } catch {
    // Analytics must never break the app.
  }
}
