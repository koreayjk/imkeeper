// 할 일에 파일·링크 붙이기. 파일은 Supabase Storage 비공개 버킷에 저장.
//   개인 일: u/<내 id>/...   함께 쓰는 목록: s/<목록 id>/...  (목록 사람들만 열 수 있음)
import { Linking, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { supabase } from './supabase';
import type { FileAttachment, LinkAttachment } from './types';

const BUCKET = 'biseo-files';
const MAX = 25 * 1024 * 1024;

const safeName = (n: string) => n.replace(/[\\/#?%*:|"<>]/g, '_').slice(-80) || 'file';
const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export async function pickAndUpload(owner: { userId: string | null; spaceId?: string }): Promise<FileAttachment | null> {
  if (!owner.userId) throw new Error('파일을 붙이려면 로그인해 주세요');
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  if (a.size && a.size > MAX) throw new Error('25MB 이하 파일만 붙일 수 있어요');
  const path = `${owner.spaceId ? `s/${owner.spaceId}` : `u/${owner.userId}`}/${rid()}-${safeName(a.name)}`;
  const body: Blob | ArrayBuffer =
    Platform.OS === 'web' && (a as { file?: File }).file ? (a as { file?: File }).file! : await (await fetch(a.uri)).arrayBuffer();
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, { contentType: a.mimeType ?? 'application/octet-stream', upsert: false });
  if (error) throw new Error('올리지 못했어요: ' + error.message);
  return { path, name: a.name, size: a.size, mime: a.mimeType };
}

export async function openFile(f: FileAttachment) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 600);
  if (error || !data?.signedUrl) throw new Error('파일을 열 수 없어요 (로그인·권한을 확인해 주세요)');
  await Linking.openURL(data.signedUrl);
}

export async function removeFile(f: FileAttachment) {
  await supabase.storage.from(BUCKET).remove([f.path]);
}

const URL_RE = /\bhttps?:\/\/[^\s<>"]+[^\s<>".,)\]]/gi;

/** 글에서 링크를 뽑고, 링크를 뺀 글을 돌려줌 */
export function extractLinks(text: string): { text: string; links: LinkAttachment[] } {
  const links: LinkAttachment[] = [];
  const rest = text.replace(URL_RE, (u) => {
    links.push({ url: u });
    return ' ';
  });
  return { text: rest.replace(/\s+/g, ' ').trim(), links };
}

export function normalizeUrl(input: string): string | null {
  const v = input.trim();
  if (!v) return null;
  const u = /^https?:\/\//i.test(v) ? v : `https://${v}`;
  try {
    const x = new URL(u);
    return x.hostname.includes('.') ? x.toString() : null;
  } catch {
    return null;
  }
}

export function linkLabel(l: LinkAttachment): string {
  if (l.title) return l.title;
  try {
    const u = new URL(l.url);
    const host = u.hostname.replace(/^www\./, '');
    if (/docs\.google\.com/.test(host)) return 'Google 문서';
    if (/drive\.google\.com/.test(host)) return 'Google 드라이브';
    if (/zoom\.us/.test(host)) return 'Zoom 회의';
    if (/youtu\.?be/.test(host)) return 'YouTube';
    return host + (u.pathname.length > 1 ? u.pathname.slice(0, 18) + (u.pathname.length > 18 ? '…' : '') : '');
  } catch {
    return l.url;
  }
}

export const fileSize = (n?: number) =>
  !n ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`;

export const openLink = (l: LinkAttachment) => Linking.openURL(l.url).catch(() => {});
