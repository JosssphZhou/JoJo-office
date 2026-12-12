// Loaded with `node --import` in front of a program whose imports a test wants to see (see
// trace-loader.mjs). It only watches: nothing about how modules load is changed.
import { register } from 'node:module';

register('./trace-loader.mjs', import.meta.url);
