import { App as CapApp } from '@capacitor/app';
import { Device } from '@capacitor/device';
import { appPlatform } from '../native/platform';
import { FEEDBACK_CONFIG, type FeedbackConfig } from './config';

/**
 * The feedback form's write: one Firestore REST `:commit` that can only create
 * a document (currentDocument.exists = false), with createdAt from the
 * server's clock. No SDK; the same code on iOS, Android and the website.
 * firestore.rules checks every field. Never an email or any contact details.
 */

export interface DeviceDetails {
  platform: string;
  appVersion: string;
  osVersion: string;
  deviceModel: string;
  locale: string;
}

const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);

function uaInfo(): { osVersion: string; deviceModel: string } {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  let os = '';
  let model = '';
  let m: RegExpMatchArray | null;
  if ((m = ua.match(/(iPhone|iPad|iPod).*? OS (\d+[_\d]*)/))) {
    os = 'iOS ' + m[2].replace(/_/g, '.');
    model = m[1];
  } else if ((m = ua.match(/Android (\d+(?:\.\d+)*)/))) {
    os = 'Android ' + m[1];
    const d = ua.match(/Android [^;]*; ([^;)]+?)(?: Build|\))/);
    model = d ? d[1] : 'Android';
  } else if ((m = ua.match(/Mac OS X (\d+[_\d]*)/))) {
    os = 'macOS ' + m[1].replace(/_/g, '.');
    model = 'Mac';
  } else if ((m = ua.match(/Windows NT (\d+\.\d+)/))) {
    os = 'Windows NT ' + m[1];
    model = 'PC';
  } else if (/CrOS/.test(ua)) {
    os = 'ChromeOS';
    model = 'Chromebook';
  } else if (/Linux/.test(ua)) {
    os = 'Linux';
    model = 'PC';
  }
  const b = ua.match(/(Edg|OPR|Firefox|CriOS|FxiOS|Chrome|Version)\/(\d+)/);
  const names: Record<string, string> = { Edg: 'Edge', OPR: 'Opera', CriOS: 'Chrome', FxiOS: 'Firefox', Version: 'Safari' };
  const browser = b ? `${names[b[1]] ?? b[1]} ${b[2]}` : 'browser';
  return { osVersion: os, deviceModel: (model ? model + ' · ' : '') + browser };
}

export async function deviceDetails(): Promise<DeviceDetails> {
  const platform = appPlatform() ?? 'web';
  const ua = uaInfo();
  const out: DeviceDetails = {
    platform,
    appVersion: 'web',
    locale: (typeof navigator !== 'undefined' && (navigator.languages?.[0] || navigator.language)) || '',
    ...ua,
  };
  if (platform !== 'web') {
    try {
      const d = await Device.getInfo();
      if (d.osVersion) out.osVersion = `${d.operatingSystem === 'ios' ? 'iOS ' : d.operatingSystem === 'android' ? 'Android ' : ''}${d.osVersion}`;
      if (d.model) out.deviceModel = (d.manufacturer && platform === 'android' ? d.manufacturer + ' ' : '') + d.model;
    } catch {
      // Keep the user-agent guess.
    }
    try {
      const t = await Device.getLanguageTag();
      if (t.value) out.locale = t.value;
    } catch {
      // Keep the browser's locale.
    }
    try {
      const a = await CapApp.getInfo();
      out.appVersion = a.version + (a.build ? ` (${a.build})` : '');
    } catch {
      out.appVersion = 'unknown';
    }
  }
  return {
    platform: clip(out.platform, 16),
    appVersion: clip(out.appVersion, 32),
    osVersion: clip(out.osVersion, 64),
    deviceModel: clip(out.deviceModel, 128),
    locale: clip(out.locale, 35),
  };
}

/** A 20-character alphanumeric document ID, as Firestore makes its own. */
export function autoId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  let out = '';
  for (let i = 0; i < 20; i++) out += chars[bytes[i] % chars.length];
  return out;
}

/** The Firestore commit for one feedback message. levelReached: ports owned. */
export function buildRequest(
  message: string,
  info: DeviceDetails,
  levelReached: number,
  id: string,
  cfg: FeedbackConfig = FEEDBACK_CONFIG,
) {
  const fb = cfg.firebase;
  const root = `projects/${fb.projectId}/databases/(default)/documents`;
  const keys = fb.apiKeys as Record<string, string>;
  const key = keys[info.platform] || keys.web || '';
  const s = (v: string) => ({ stringValue: v });
  const level = Math.max(0, Math.min(100000, Math.floor(levelReached || 0)));
  return {
    url: `${fb.baseUrl}/v1/${root}:commit?key=${encodeURIComponent(key)}`,
    body: {
      writes: [
        {
          update: {
            name: `${root}/${fb.collection}/${id}`,
            fields: {
              message: s(message),
              gameId: s(cfg.gameId),
              appVersion: s(info.appVersion),
              platform: s(info.platform),
              osVersion: s(info.osVersion),
              deviceModel: s(info.deviceModel),
              locale: s(info.locale),
              levelReached: { integerValue: String(level) },
            },
          },
          // A create, never an overwrite, so the rules' create clause applies.
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ],
    },
  };
}

export class FeedbackError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
  }
}

export async function sendFeedback(message: string, levelReached: number, cfg: FeedbackConfig = FEEDBACK_CONFIG) {
  const text = message.trim().slice(0, cfg.maxLength);
  const req = buildRequest(text, await deviceDetails(), levelReached, autoId(), cfg);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.firebase.timeoutMs);
  try {
    let res: Response;
    try {
      res = await fetch(req.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req.body),
        signal: ctl.signal,
      });
    } catch (e) {
      throw new FeedbackError(e instanceof Error ? e.message : 'network', ctl.signal.aborted ? 'timeout' : 'network');
    }
    if (!res.ok) {
      let detail = '';
      try {
        const j = (await res.json()) as { error?: { status?: string; message?: string } };
        detail = j.error?.status || j.error?.message || '';
      } catch {
        // No body.
      }
      throw new FeedbackError(`Firestore ${res.status} ${detail}`, `http_${res.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}
