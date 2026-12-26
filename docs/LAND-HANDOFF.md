# Land checkpoint in progress

The last self-contained checkpoint before the new sign and shoreline work is 4062bdc. The newest commits are work in progress at the owner's request. Do not deploy or treat them as verified.

- Complete sign frame registration, unified post and panel fall, momentum loss and damage, persistence and resetPosts on restart. Do not replace gantry or concrete collisions. Check remote actor promotion and all vehicle types. Test small signs, large signs and lamps at 30, 60, 100 and 300 km/h.
- Complete shoreline depth interpolation at the near and far terrain boundary. Compare road and aerial images at km 634.9, 870.05 and 938.7 on all presets.
- The prior tree and wall sweep passed both route segments. Both confirmed exposed shoreline bridge foundations at km 511.904 were repaired and rechecked. Track the remaining bank profile warnings separately.
- Two shoulder drives entered at 355 km/h. Queues and unsafe paths still cause braking. Recheck seed 85860390 scene 10 after a loading timeout. Finish isolated six-level timings versus 6cb2b9b. The prior 10.8% Extreme slowdown has no final retest yet. Target RTX 5060 hardware was unavailable.
- After integration run typecheck, lint, focused tests, and npm run verify alone on a fresh fetch from a new f7cb7c7..land bundle. Run Chromium and the shader probe again. Prior verification at b1e05b7 does not certify this checkpoint.
