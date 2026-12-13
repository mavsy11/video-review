<p align="center"><img src="assets/favicon.svg" width="96" alt=""></p>

<h1 align="center">video-review</h1>

<p align="center">Una skill para Claude Code: marcás el video como si fuera una captura de pantalla, dejás notas en el momento exacto y Claude hace los cambios.</p>

---

## Qué hace

- Abre cualquier video en un reproductor local (`localhost:4795`).
- Dibujás encima con lápiz, círculo, flecha o recuadro: el video se pausa solo y escribís qué cambiar.
- O escribís (o dictás con Hex / Wispr Flow) en la caja de abajo, sin marcar nada: "hacé un zoom in en esta toma".
- Pegás imágenes de referencia con ⌘V.
- Apretás **Copiar notas** y las pegás en el chat, debajo de lo que quieras decirle a Claude.
- Claude lee cada nota con su segundo, el cuadro exacto, la captura con tu marca y qué hay debajo de la marca, y edita.
- Te responde dentro del reproductor: nota hecha o una pregunta.

Todo corre en tu máquina. No se sube nada.

## Requisitos / Requirements

| | |
| --- | --- |
| Agente / Agent | [Claude Code](https://claude.com/claude-code) (o cualquier agente que lea skills / any agent that reads `SKILL.md` skills) |
| Node | 18 o más nuevo / 18+ |
| ffmpeg + ffprobe | macOS `brew install ffmpeg` · Ubuntu/Debian `sudo apt install ffmpeg` · Windows `winget install Gyan.FFmpeg` |
| Navegador / Browser | cualquiera / any (abre `localhost:4795`) |
| Sistema / OS | macOS ✔ · Linux debería andar / should work · Windows sin probar / untested |

Sin `npm install`, sin cuentas, sin claves. Todo corre en tu máquina. / No dependencies, accounts or API keys; everything runs locally.

Para revisar que esté todo / To check your setup:

```bash
node ~/.claude/skills/video-review/scripts/review.mjs check
```

El agente corre este chequeo solo la primera vez y te dice qué falta instalar. / The agent runs this check itself and tells you what's missing.

## Instalar / Install

```bash
npx skills add mavsy11/video-review -g
```

O a mano:

```bash
git clone https://github.com/mavsy11/video-review ~/.claude/skills/video-review
```

## Usar

Pedíselo a Claude: *"quiero marcar este video"*, *"revisemos el render"*, *"leé mis notas del video"*.

| Tecla | Qué hace |
| --- | --- |
| arrastrar sobre el video | marcar (se pausa solo) |
| Enter | guardar la nota |
| Espacio | play / pausa |
| ← → | 2 s (con Shift, 10 s) |
| `,` `.` | cuadro a cuadro |
| P C F R | lápiz, círculo, flecha, recuadro |
| N | ir a la caja de notas |

Las notas se guardan en `<video>.review/`, al lado del video. Se borran de a una con el tachito o todas las hechas con **Limpiar**.

## Licencia

MIT
