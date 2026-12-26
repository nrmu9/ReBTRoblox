const AMBIENT_REFLECTION = "vec3 radiance = getAmbientLightIrradiance( ambientLightColor ) * RECIPROCAL_PI;"

/** three r188+ reflects ambient light, which greys dark avatars. The scene's lights were measured without it. */
export const withoutAmbientReflection = (chunk: string) =>
	chunk.replace(AMBIENT_REFLECTION, "vec3 radiance = vec3( 0.0 );")
