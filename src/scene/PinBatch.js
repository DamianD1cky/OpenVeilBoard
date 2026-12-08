import {
  Color, CylinderGeometry, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial,
  Quaternion, SphereGeometry, Vector3, mergeGeometries,
} from "../engine/index.js";

const PIN_COLORS = new Map(Object.entries({
  red: "#a63125", blue: "#49687e", green: "#587257", yellow: "#bd984e", black: "#35312b",
}).map(([color, hex]) => [color, new Color(hex)]));
const ATTRIBUTES = ["pinPose", "pinRotation", "pinInk"];

function writeSlot(array, offset, first, second, third, fourth) {
  const storedFirst = Math.fround(first);
  const storedSecond = Math.fround(second);
  const storedThird = Math.fround(third);
  const storedFourth = Math.fround(fourth);
  if (array[offset] === storedFirst && array[offset + 1] === storedSecond &&
    array[offset + 2] === storedThird && array[offset + 3] === storedFourth) return false;
  array[offset] = storedFirst;
  array[offset + 1] = storedSecond;
  array[offset + 2] = storedThird;
  array[offset + 3] = storedFourth;
  return true;
}

export class PinBatch {
  constructor(app) {
    const shaft = new CylinderGeometry(0.012, 0.008, 0.048, 8);
    const head = new SphereGeometry(0.026, 12, 8).translate(0, 0.032, 0);
    this.geometry = mergeGeometries([shaft, head]);
    this.geometry.computeBoundingBox();
    this.material = new MeshStandardMaterial({ roughness: 0.35, metalness: 0.35 });
    this.material.hooks = {
      key: "board-pin-instances",
      attributes: { pinPose: {}, pinRotation: {}, pinInk: {} },
      varyings: { pinInk: "vec4f" },
      functions: `fn rotatePin(vector: vec3f, rotation: vec4f) -> vec3f {
  let delta = 2.0 * cross(rotation.xyz, vector);
  return vector + rotation.w * delta + cross(rotation.xyz, delta);
}`,
      vertex: `
  positionLocal = rotatePin(positionLocal * attr.pinPose.w, attr.pinRotation) + attr.pinPose.xyz;
  normalLocal = rotatePin(normalLocal, attr.pinRotation);
  v.pinInk = attr.pinInk;`,
      color: `diffuseColor = vec4f(v.pinInk.rgb, diffuseColor.a);`,
      surface: `emissive = v.pinInk.rgb * v.pinInk.a;`,
    };
    this.object = new InstancedMesh(this.geometry, this.material, 0);
    this.object.castShadow = true;
    this.object.frustumCulled = false;
    this.object.visible = false;
    this.object.instanceDamage = new Map();
    this.cards = new Map();
    this.freeSlots = [];
    this.slotCount = 0;
    this.position = new Vector3();
    this.rotation = new Quaternion();
    this.scale = new Vector3();
    this.root = app.scene;
    this.resize(32);
    this.off = app.onFrame(() => this.sync(), 0.8);
  }

  add(card) {
    const slot = this.freeSlots.pop() ?? this.slotCount++;
    this.cards.set(card, { version: 0, bounds: null, slot, world: new Float32Array(8), ink: new Float32Array(4) });
  }

  remove(card) {
    const entry = this.cards.get(card);
    if (!entry) return;
    this.freeSlots.push(entry.slot);
    this.cards.delete(card);
    if (!this.cards.size) {
      this.freeSlots.length = 0;
      this.slotCount = 0;
    }
  }

  resize(capacity) {
    this.capacity = capacity;
    for (const name of ATTRIBUTES) {
      this.geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(capacity * 4), 4));
    }
  }

  sync() {
    if (this.slotCount > this.capacity) this.resize(Math.max(this.capacity * 2, this.slotCount));
    const attributes = ATTRIBUTES.map((name) => this.geometry.attributes[name]);
    const changes = [false, false, false];
    const instances = this.object.instanceDamage;
    instances.clear();
    const hideSlot = (slot) => {
      if (writeSlot(attributes[0].array, slot * 4, 0, 0, 0, 0)) changes[0] = true;
    };
    for (const slot of this.freeSlots) hideSlot(slot);
    for (const [card, entry] of this.cards) {
      const pin = card.pin;
      let parent = pin;
      while (parent && parent !== this.root && parent.visible) parent = parent.parent;
      if (parent !== this.root) {
        hideSlot(entry.slot);
        continue;
      }
      pin.updateWorldMatrix(true, false);
      pin.matrixWorld.decompose(this.position, this.rotation, this.scale);
      const { position, rotation, scale } = this;
      const color = PIN_COLORS.get(card.note.pinColor) ?? PIN_COLORS.get("red");
      const glow = card.pinSelected ? 0.78 : card.pinHovered ? 0.42 : 0;
      const poseChanged = writeSlot(entry.world, 0, position.x, position.y, position.z, scale.x);
      const rotationChanged = writeSlot(entry.world, 4, rotation.x, rotation.y, rotation.z, rotation.w);
      const inkChanged = writeSlot(entry.ink, 0, color.r, color.g, color.b, glow);
      if (!entry.bounds || poseChanged || rotationChanged) {
        entry.bounds = this.geometry.boundingBox.clone().applyMatrix4(pin.matrixWorld);
      }
      if (poseChanged || rotationChanged || inkChanged) entry.version++;
      const offset = entry.slot * 4;
      const poseUpload = writeSlot(attributes[0].array, offset, position.x, position.y, position.z, scale.x);
      const rotationUpload = writeSlot(attributes[1].array, offset, rotation.x, rotation.y, rotation.z, rotation.w);
      const inkUpload = writeSlot(attributes[2].array, offset, color.r, color.g, color.b, glow);
      changes[0] ||= poseUpload;
      changes[1] ||= rotationUpload;
      changes[2] ||= inkUpload;
      instances.set(pin, entry);
    }
    attributes.forEach((attribute, index) => {
      if (changes[index]) attribute.needsUpdate = true;
    });
    this.object.count = this.slotCount;
    this.object.visible = instances.size > 0;
  }

  dispose() {
    this.off();
    this.cards.clear();
    this.object.instanceDamage.clear();
    this.geometry.dispose();
    this.material.dispose();
    this.object.removeFromParent();
  }
}
