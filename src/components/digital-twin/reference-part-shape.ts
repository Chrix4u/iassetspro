/** Generic component symbols for navigation. Never infer physical geometry,
 * dimensions, installation orientation, clearances or disassembly from a name. */
export type PartSymbol='bearing'|'motor'|'fan'|'roller'|'pump'|'gearbox'|'chain'|'valve'|'cabinet'|'heater'|'sensor'|'fastener'|'frame'|'unknown';
export function partSymbol(name:string):PartSymbol {
 const n=name.toLowerCase();
 const patterns: Array<[PartSymbol,RegExp]>=[
  ['bearing',/\b(bearing|bushing|bush)\b/],
  ['motor',/\b(motor|servo|actuator)\b/],
  ['gearbox',/\b(gearbox|gear box|reducer|transmission)\b/],
  ['fan',/\b(fan|blower|impeller)\b/],
  ['roller',/\b(roller|roll|drum|shaft|pulley)\b/],
  ['pump',/\b(pump|compressor)\b/],
  ['chain',/\b(chain|belt|conveyor|sprocket)\b/],
  ['valve',/\b(valve|damper)\b/],
  ['cabinet',/\b(panel|cabinet|controller|plc|enclosure)\b/],
  ['heater',/\b(heater|heating|burner|furnace|chamber|dryer)\b/],
  ['sensor',/\b(sensor|probe|encoder|thermocouple|switch|transmitter)\b/],
  ['fastener',/\b(bolt|screw|nut|fastener|washer)\b/],
  ['frame',/\b(frame|stand|support|bed|housing|casing)\b/],
 ];
 return patterns.find(([,pattern])=>pattern.test(n))?.[0]||'unknown';
}
