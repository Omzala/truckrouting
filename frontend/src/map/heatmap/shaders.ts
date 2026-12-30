export const VERTEX_SHADER = `#version 300 es
uniform mat4 u_matrix;
uniform vec4 u_area;      // west, north, east, south on the map's unit square
in vec2 a_corner;
out vec2 v_place;         // 0..1 across the area

void main() {
  v_place = a_corner;
  gl_Position = u_matrix * vec4(mix(u_area.xy, u_area.zw, a_corner), 0.0, 1.0);
}`;

export const FRAGMENT_SHADER = `#version 300 es
precision highp float;
precision highp sampler3D;

uniform sampler3D u_weather;  // red: wind, green: rain, blue: snow. Depth is the hour.
uniform sampler2D u_corridor; // how close to a route: 1 on it, fading to 0 at the edge
uniform sampler2D u_colors;   // colour by risk index, 0 to 5
uniform vec3 u_size;          // columns, rows and hours in u_weather
uniform float u_hour;
uniform vec4 u_wind_starts;   // where Moderate, High, Severe and No Travel begin
uniform vec4 u_rain_starts;
uniform vec4 u_snow_starts;
uniform vec3 u_show;          // 1 for each condition that counts
uniform float u_opacity;

in vec2 v_place;
out vec4 o_color;

// The same sum as riskIndex() in lib/risk.ts: whole numbers are where a risk level starts.
float riskIndex(float reading, vec4 starts) {
  if (reading >= starts.w) return min(4.0 + (reading - starts.w) / starts.w, 4.99);
  if (reading >= starts.z) return 3.0 + (reading - starts.z) / (starts.w - starts.z);
  if (reading >= starts.y) return 2.0 + (reading - starts.y) / (starts.z - starts.y);
  if (reading >= starts.x) return 1.0 + (reading - starts.x) / (starts.y - starts.x);
  return reading / starts.x;
}

void main() {
  float near = texture(u_corridor, v_place).r;
  if (near <= 0.0) discard;

  // Sample at texel centres. The hardware blends between neighbours and between hours.
  vec3 place = (vec3(v_place * (u_size.xy - 1.0), u_hour) + 0.5) / u_size;
  vec3 weather = texture(u_weather, place).rgb;
  float index = max(
    u_show.x * riskIndex(weather.r, u_wind_starts),
    max(u_show.y * riskIndex(weather.g, u_rain_starts),
        u_show.z * riskIndex(weather.b, u_snow_starts)));

  vec4 color = texture(u_colors, vec2(index / 5.0, 0.5));

  // A fine line where one risk level turns into the next, like the contours on a weather map.
  float border = abs(fract(index + 0.5) - 0.5) / max(fwidth(index), 1e-4);
  float line = index > 0.5 ? 1.0 - smoothstep(0.4, 1.3, border) : 0.0;
  color = mix(color, vec4(color.rgb * 0.55, 0.9), line * 0.45);

  float alpha = color.a * near * u_opacity;
  o_color = vec4(color.rgb * alpha, alpha);
}`;
