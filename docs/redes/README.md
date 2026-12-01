# Otras redes: qué se puede y qué no (01/12/2026)

| Red | Cómo | Límite |
|---|---|---|
| Facebook (página) | Misma app de Meta, configuración con permisos de páginas (`prompt-facebook.md`) | 30 reels por día por API |
| LinkedIn (perfil de Marco) | `linkedin-publish` (texto e imagen) | El token dura 60 días; hay que reconectar |
| TikTok | App propia: TikTok no aprueba "una herramienta para subir contenido a las cuentas que vos o tu equipo manejan" (Content Sharing Guidelines). Sin auditoría, todo sale privado (SELF_ONLY) | Alternativa: servicio con app aprobada (Upload-Post, plan Basic US$ 24/mes) o subirlo a mano desde el celular |
| YouTube Shorts | App propia en Google Cloud: los videos de proyectos sin auditar quedan **bloqueados como privados** y no se pueden pasar a públicos desde YouTube Studio; la auditoría se pide por formulario | Upload-Post los publica también (plan gratis: 10 subidas por mes) |

Fuentes:
- https://developers.tiktok.com/doc/content-sharing-guidelines
- https://developers.tiktok.com/docs/en/content-posting-api-reference-direct-post
- https://support.google.com/youtube/answer/7300965 (videos bloqueados como privados)
- https://developers.google.com/youtube/v3/guides/quota_and_compliance_audits
- https://www.upload-post.com/pricing.md
