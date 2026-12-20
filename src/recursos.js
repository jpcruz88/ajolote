// CSS y JavaScript del navegador viven en src/web/; se leen una vez al arrancar y van dentro de cada página.
import { readFileSync } from 'node:fs';

export const recurso = (nombre) => `\n${readFileSync(new URL(`./web/${nombre}`, import.meta.url), 'utf8')}`;
