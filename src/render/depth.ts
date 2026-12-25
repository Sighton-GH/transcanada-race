/**
 * One picture holds a mirror 30 cm from the eye and a hillside 5 km away. An ordinary depth buffer (1 to 0 over that range,
 * whole numbers) cannot tell surfaces a metre apart at 1 km, so they flickered through each other. Depth runs from far (0)
 * to near (1) in floating point instead, which resolves about a millimetre at 1 km. Floating point needs a buffer
 * without a stencil; nothing here uses one.
 */
export const DEPTH_OPTIONS={stencil:false,useReverseDepthBuffer:true} as const;
/** Near planes (m). Where the depth buffer has to stay a plain one (no post-processing, or no EXT_clip_control) its precision grows with these. */
export const NEAR_M={drive:.4,cockpit:.1,orbit:.3,showroom:.1} as const;
