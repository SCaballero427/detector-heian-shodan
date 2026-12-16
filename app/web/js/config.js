// Versión y conexión con Supabase.
export const CONFIG = {
  versionApp: '0.2.0',
  maxGrabaciones: 10,                // grabaciones que se guardan en el teléfono (las más antiguas se borran)

  // Supabase (ver supabase/LEEME.md). Solo la clave pública («publishable» o «anon»): NUNCA la secreta.
  // Vacíos = nada sale del teléfono: no se puede compartir ni calificar.
  supabaseUrl: 'https://pbfklsylajzvmddqshnv.supabase.co',
  supabaseClave: 'sb_publishable_3eQeA2tgDfxNsyHU4XobmQ_y3L3g2Vx',  // la publicable, nunca la secreta
};
