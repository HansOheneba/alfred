const files = new Map();
const join = (parts) => parts.map((part) => (typeof part === 'string' ? part : part.uri)).join('/');

export class File {
  constructor(...parts) {
    this.uri = join(parts);
  }
  get exists() {
    return files.has(this.uri);
  }
  textSync() {
    return files.get(this.uri);
  }
  async text() {
    return files.get(this.uri);
  }
  writeSync(text) {
    files.set(this.uri, text);
  }
  write(text) {
    files.set(this.uri, text);
  }
  create() {
    files.set(this.uri, '');
  }
  moveSync(to) {
    files.set(to.uri, files.get(this.uri));
    files.delete(this.uri);
    this.uri = to.uri;
  }
  delete() {
    files.delete(this.uri);
  }
}

export class Directory {
  constructor(...parts) {
    this.uri = join(parts);
  }
  exists = false;
  create() {}
  delete() {}
}

export const Paths = { cache: { uri: 'file:///cache' }, document: { uri: 'file:///document' } };
