# Almacén GPC

App web de almacén para el taller: los operarios piden material desde el celular sin usuario y el encargado despacha desde un panel con login. El stock se descuenta solo y todo queda registrado.

- **Página de planta** (`index.html`): sin login. Estantería con buscador, remisión con folio y estado de las remisiones de cada operario.
- **Panel admin** (`admin.html`): con correo y contraseña. Despacho, inventario (kardex), herramientas prestadas, compras, **registro** de todas las remisiones y movimientos (descargable a Excel) y ajustes (operarios, obras, PIN de planta y QR).

La página se publica en **GitHub Pages** y los datos viven en **Supabase**, una base Postgres en la nube con plan gratis. GitHub Pages solo sirve archivos y no puede guardar datos, por eso se usan los dos.

```
gpc-almacen/
├── index.html            página de planta (operarios)
├── admin.html            panel del encargado
├── css/styles.css
├── js/config.js          ← aquí van la URL y la llave pública de Supabase
├── js/comun.js           utilidades compartidas
├── js/operario.js
├── js/admin.js
└── supabase/
    ├── 01_esquema.sql        tablas, permisos y funciones
    └── 02_datos_iniciales.sql materiales de uso diario + tu correo de admin
```

---

## Puesta en marcha (una sola vez, unos 20 minutos)

### 1. Crear la base en Supabase
1. Entra a <https://supabase.com>, crea una cuenta y un proyecto nuevo. Escoge la región **South America (São Paulo)**, que es la más cercana. Guarda la contraseña de la base en un lugar seguro.
2. Ve a **SQL Editor → New query**, pega **todo** `supabase/01_esquema.sql` y dale **Run**.
3. Abre `supabase/02_datos_iniciales.sql`, cambia `tu-correo@empresa.com` por tu correo real, pégalo en una consulta nueva y dale **Run**.

### 2. Crear tu usuario de administrador
1. **Authentication → Users → Add user → Create new user**. Usa el **mismo correo** del paso anterior, ponle una contraseña y marca *Auto Confirm User*.
2. **Authentication → Sign In / Providers**: desactiva **Allow new users to sign up**. Así nadie más puede crearse una cuenta. Aunque alguien lo lograra, la base solo deja entrar al panel a los correos de la tabla `admins`.

### 3. Conectar la página con la base
1. En tu proyecto de Supabase dale al botón **Connect**, arriba. Si prefieres, ve a **Project Settings → API Keys**. Copia dos cosas:
   - **Project URL**: algo como `https://abcd1234.supabase.co`.
   - **Publishable key**: empieza por `sb_publishable_`. Si no aparece, dale *Create new API keys*. En proyectos viejos se llama **anon public** y empieza por `eyJ`; sirve igual.
2. Pégalas en `js/config.js`.

> La *publishable key* es pública a propósito y puede ir en GitHub: con ella solo se puede hacer lo que permiten las reglas de la base. **Nunca** pongas la *Secret key* (`sb_secret_…`) ni la *service_role* en ningún archivo.

### 4. Publicar en GitHub Pages
1. Crea un repositorio en GitHub, por ejemplo `almacen-gpc`, y sube todo el contenido de esta carpeta: los `.html`, y las carpetas `css`, `js` y `supabase`.
2. En el repositorio ve a **Settings → Pages → Build and deployment**. En Source elige *Deploy from a branch*, en Branch elige `main` y la carpeta `/ (root)`, y guarda.
3. En uno o dos minutos queda en `https://TU-USUARIO.github.io/almacen-gpc/`.
   - Operarios: `https://TU-USUARIO.github.io/almacen-gpc/`
   - Panel: `https://TU-USUARIO.github.io/almacen-gpc/admin.html`
4. En Supabase, en **Authentication → URL Configuration**, pon esa dirección como *Site URL*.

> Con una cuenta gratis de GitHub el repositorio debe ser **público** para usar Pages. No pasa nada, porque el código no contiene datos ni claves secretas. El inventario y los pedidos están en Supabase, protegidos por las reglas de la base.

### 5. Primer uso
1. Entra al panel, ve a **Ajustes** y pon un **PIN de planta**. Como el link de GitHub Pages es público, el PIN evita que alguien de afuera mande remisiones falsas. Cada operario lo escribe una vez y su celular lo recuerda.
2. En **Ajustes** escribe la lista de operarios y obras.
3. En **Ajustes** imprime el **QR** y pégalo en la planta.
4. En **Inventario** haz el conteo inicial: escribe el stock de cada material.

---

## Quién puede hacer qué
Las reglas viven en la base, no en el HTML, así que no se pueden saltar editando la página.

| | Operario (sin login) | Admin (con login y en la tabla `admins`) |
|---|---|---|
| Ver estantería y stock | ✓ | ✓ |
| Enviar remisión | ✓ (con PIN si está activo) | ✓ |
| Ver estado de remisiones y herramientas prestadas | ✓ | ✓ |
| Despachar / rechazar | ✗ | ✓ |
| Cambiar stock, mínimos, materiales | ✗ | ✓ |
| Ver kardex y registro completo | ✗ | ✓ |
| Cambiar PIN, operarios y obras | ✗ | ✓ |

Para agregar otro administrador: créale el usuario en *Authentication → Users* y corre
`insert into public.admins (email) values ('correo@empresa.com');` en el SQL Editor.

## Qué queda registrado
- **Remisiones**: folio consecutivo, fecha y hora, operario, obra, materiales y cantidades pedidas, observaciones, estado, lo que de verdad se entregó, motivo si se rechazó y hora de cierre.
- **Movimientos de kardex**: cada salida, entrada, ajuste de conteo y devolución, con el stock antes y después.

Los dos se filtran por fechas, operario y obra en **Registro**, y se descargan en CSV para abrir en Excel.

## Cosas para tener en cuenta
- **Plan gratis de Supabase**: pausa el proyecto si pasa **7 días sin uso**. Con uso diario no pasa. Si se pausa, se reactiva desde el panel de Supabase y no se pierde nada.
- **Copias de seguridad**: el plan gratis no guarda copias automáticas descargables. Cada mes, descarga el CSV de Registro, o usa *Database → Backups* si pasan a un plan pago.
- Si cambias algo de la base, edita `01_esquema.sql` y vuélvelo a correr. Está hecho para poder correrse varias veces sin borrar datos.
