// =====================================================================
// Configuración de conexión a Supabase
// Los dos valores salen de Supabase → botón "Connect" del proyecto,
// o de Project Settings → API Keys.
// Usa la "Publishable key" (empieza por sb_publishable_). En proyectos viejos
// se llama "anon public" (empieza por eyJ...); sirve igual.
// Es pública a propósito: los permisos de verdad están en la base (01_esquema.sql).
// NUNCA pongas aquí la "Secret key" (sb_secret_...) ni la "service_role".
// =====================================================================
window.GPC_CONFIG = {
  SUPABASE_URL: 'https://ikekptijancosfwaqnat.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_L1Sh8TEx5zlfFyJ5ztNvdQ_twP1RljV'
};
