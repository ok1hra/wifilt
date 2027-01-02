/* timesig_synth.h — the long-wave time signals as their transmitters send
 * them: for the gate `timesig` and the test signal ([radio] type=mock), never
 * for the decoder, which has its own idea of them (docs/TIMESIGNALS.md).
 *
 * Copyright (C) 2026 Dan Pech OK1HRA.
 * Part of IonoSpotter. GPL-3.0-or-later.
 */
#pragma once

#include <glib.h>

#include "timesig_dec.h"

G_BEGIN_DECLS

typedef struct _SkimTsSynth SkimTsSynth;

SkimTsSynth *skim_ts_synth_new(SkimTsId id);
void         skim_ts_synth_free(SkimTsSynth *s);
/* The carrier's level and phase (re, im; full level = 1) at a UTC time:
 * whole unix seconds and the part of one. Times go forward. */
void         skim_ts_synth_at(SkimTsSynth *s, gint64 utc, double frac, double out[2]);
/* Local time's offset at the station on a UTC second, minutes (EU rules;
 * Moscow, Irkutsk's code: +180). */
int          skim_ts_synth_offset(SkimTsId id, gint64 utc);

G_END_DECLS
