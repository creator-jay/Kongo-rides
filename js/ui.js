import { supabase } from './supabaseClient.js';
export const $ = (id) => document.getElementById(id);
export const say = (text) => { $('message').textContent = text; };
export const show = (id, on) => { $(id).hidden = !on; };
export async function rpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}
export async function rows(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}
// Run a task repeatedly without overlapping itself
export function every(ms, task) {
  const loop = async () => {
    try { await task(); } catch (e) { say(e.message); }
    setTimeout(loop, ms);
  };
  loop();
}
export const safely = (task) => async (event) => {
  event?.preventDefault();
  try { say(''); await task(); } catch (e) { say(e.message); }
};
