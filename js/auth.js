import { supabase } from './supabaseClient.js';

export async function getProfile() {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) return null;
  const { data, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).single();
  if (error) throw error;
  return data;
}

export async function signUp({ email, password, fullName, phone, role, vehicle, plate, category, country, city }) {
  const { data, error } = await supabase.auth.signUp({
    email, password,
    options: { data: { full_name: fullName, phone, role, vehicle, plate, category, country, city } },
  });
  if (error) throw error;
  return data.session; // null when email confirmation is on
}

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signOut() {
  await supabase.auth.signOut();
  location.replace('index.html');
}

export async function requireRole(role) {
  const profile = await getProfile();
  if (!profile || profile.role !== role) {
    location.replace('index.html');
    return new Promise(() => {}); // stop the page while it redirects
  }
  return profile;
}
