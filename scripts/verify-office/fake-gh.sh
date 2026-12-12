#!/bin/sh
# The verify office's gh (instance.ts points AGENT_OFFICE_GH here): it answers only the merge watch's
# `gh pr list --state merged`, from the file `npm run verify -- merge <number>` writes, and [] to anything
# else. It never reaches GitHub.
case " $* " in
  *" --state merged "*) if [ -f "$VERIFY_MERGED" ]; then cat "$VERIFY_MERGED"; else echo "[]"; fi ;;
  *) echo "[]" ;;
esac
