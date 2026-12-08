export class RenderInputs {
  constructor() {
    this.previous = [];
    this.current = [];
  }

  changed(items, inputs, mode) {
    const values = this.current;
    values.length = 0;
    for (const input of inputs) values.push(input);
    for (const item of items) captureRenderItem(values, item, mode);
    const changed = !sameRenderInputs(values, this.previous);
    if (changed) {
      this.current = this.previous;
      this.previous = values;
    }
    return changed;
  }
}

export function sameRenderInputs(values, previous) {
  return values.length === previous.length && values.every((value, index) => value === previous[index]);
}

export function captureRenderItem(values, { object, geometry, material, group, groupOrder, renderOrder }, mode) {
  values.push(object, geometry, material, group, object.count, groupOrder, renderOrder, object.castShadow);
  appendValues(values, object.matrixWorld.elements);
  if (object.skeleton) {
    object.skeleton.update();
    values.push(object.skeleton, object.skeleton.version);
  }
  values.push(geometry.drawRange.start, geometry.drawRange.count, geometry.index, geometry.index?.version);
  if (group) values.push(group.start, group.count, group.materialIndex);
  for (const name in geometry.attributes) {
    const attribute = geometry.attributes[name];
    values.push(attribute, attribute.version);
  }
  values.push(material.side, material.depthWrite, material.depthTest, material.depthCompare,
    material.polygonOffset, material.polygonOffsetFactor, material.polygonOffsetUnits,
    material.alphaTest, material.colorWrite, material.hooks?.key);
  if (mode === "shadow") values.push(material.shadowSide);
  if (material.alphaTest > 0 || mode === "color") {
    values.push(material.opacity);
    appendTexture(values, material.map);
    appendTexture(values, material.alphaMap);
  }
  if (mode === "ao" || mode === "color") {
    appendTexture(values, material.normalMap);
    appendTexture(values, material.bumpMap);
    appendValue(values, material.normalScale);
    values.push(material.bumpScale);
  }
  if (mode === "color") {
    values.push(material.version, material.roughness, material.metalness,
      material.clearcoat, material.clearcoatRoughness, material.emissiveIntensity, material.envMapIntensity,
      material.specularIntensity, material.ior, material.blending, material.premultipliedAlpha,
      material.transparent, material.forceSinglePass, material.aoMapIntensity,
      material.anisotropy, material.anisotropyRotation, material.envMap,
      object.userData?.projectMediaGoboRelease, object.userData?.ropeOpacity);
    appendValue(values, material.color);
    appendValue(values, material.emissive);
    appendValue(values, material.specularColor);
    appendTexture(values, material.roughnessMap);
    appendTexture(values, material.metalnessMap);
    appendTexture(values, material.emissiveMap);
    appendTexture(values, material.aoMap);
  }
  if (mode === "ao" || mode === "color" || material.alphaTest > 0 || material.hooks?.vertex || material.hooks?.clip) {
    for (const name in material.hooks?.uniforms) {
      const uniform = material.hooks.uniforms[name];
      if (uniform.update) values.push(NaN);
      appendValue(values, uniform.value);
    }
    for (const name in material.hooks?.textures) {
      const binding = material.hooks.textures[name];
      appendTexture(values, binding?.texture ?? binding);
    }
  }
}

function appendValues(values, items) {
  for (const item of items) values.push(item);
}

function appendValue(values, value) {
  if (value?.elements) appendValues(values, value.elements);
  else if (Array.isArray(value) || ArrayBuffer.isView(value)) appendValues(values, value);
  else if (value?.isColor) values.push(value.r, value.g, value.b);
  else if (typeof value?.x === "number") values.push(value.x, value.y, value.z, value.w);
  else values.push(value);
}

function appendTexture(values, texture) {
  values.push(texture, texture?.version, texture?.rotation, texture?.wrapS, texture?.wrapT,
    texture?.minFilter, texture?.magFilter, texture?.anisotropy);
  if (texture?.matrixAutoUpdate) {
    appendValue(values, texture.offset);
    appendValue(values, texture.repeat);
    appendValue(values, texture.center);
  } else {
    appendValue(values, texture?.matrix);
  }
}
