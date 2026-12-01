// Service worker mínimo: solo habilita la instalación como app ("Agregar a pantalla
// de inicio"). Siempre intenta la red primero para no servir versiones viejas.
// Solo se ocupa de los archivos de la propia app: los pedidos a Supabase y a otros
// servidores pasan directo, así un error de conexión se ve como lo que es.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(req).catch(async () => (await caches.match(req)) || Response.error())
  );
});
