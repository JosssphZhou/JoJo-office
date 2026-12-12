#!/usr/bin/env node
// Public rooms, demo visits and the read-only publisher never load the local office CLI.
const command = process.argv[2];
const entries = {
  visitor: ['../dist/server/server/visitor/main.js', 'visitorCommand'],
  room: ['../dist/server/server/room/main.js', 'roomCommand'],
  publish: ['../dist/server/server/publisher/main.js', 'publisherCommand'],
};
const selected = Object.hasOwn(entries, command) ? entries[command] : null;
import(selected ? selected[0] : '../dist/server/server/cli.js')
  .then((entry) => selected && entry[selected[1]](process.argv.slice(3)))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
