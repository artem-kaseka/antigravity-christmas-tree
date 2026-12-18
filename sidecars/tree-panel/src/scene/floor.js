import * as THREE from "three";

export function createFloorSheen() {
  const geo = new THREE.CircleGeometry(4.4, 64);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv * 2.0 - 1.0;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        float r = length(vUv);
        if (r > 1.0) discard;
        float inner = exp(-r * r * 6.5);
        float outer = exp(-r * r * 2.2) * (1.0 - r);
        vec3 gold = vec3(0.42, 0.28, 0.08) * inner * 0.28;
        vec3 pine = vec3(0.05, 0.22, 0.1) * outer * 0.22;
        gl_FragColor = vec4(gold + pine, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = "floor-sheen";
  mesh.position.y = 0.002;
  mesh.userData.noMirror = true;
  mesh.renderOrder = 1;
  return mesh;
}
