// 비서가 기억하는 것 — 채팅에서 말한 오래 가는 사실. 서버가 저장하고, 앱에서는 보고 지우기만 함.
import { supabase } from './supabase';

export interface Memory {
  id: string;
  fact: string;
}

export async function listMemories(): Promise<Memory[]> {
  const { data, error } = await supabase.from('biseo_memory').select('id,fact').order('created_at', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Memory[];
}

export async function deleteMemory(id: string): Promise<void> {
  const { error } = await supabase.from('biseo_memory').delete().eq('id', id);
  if (error) throw error;
}

export async function clearMemories(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase.from('biseo_memory').delete().in('id', ids);
  if (error) throw error;
}
