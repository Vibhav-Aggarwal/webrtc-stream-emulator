/**
 * Lightweight Zero-Dependency Chrome DevTools Protocol (CDP) WebSocket Client
 * Compatible with Node.js 20+ built-in WebSocket and fetch APIs.
 */

class CdpClient {
  constructor(options = {}) {
    this.host = options.host || '127.0.0.1';
    this.port = options.port || 9334;
    this.ws = null;
    this.messageId = 1;
    this.pendingCallbacks = new Map();
  }

  async listTargets() {
    const url = `http://${this.host}:${this.port}/json`;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      return await res.json();
    } catch (err) {
      throw new Error(`Failed to connect to CDP endpoint at ${url}: ${err.message}`);
    }
  }

  async findTarget(matchString = '') {
    const targets = await this.listTargets();
    if (!matchString) {
      return targets.find(t => t.type === 'page');
    }
    const lower = matchString.toLowerCase();
    return targets.find(t => 
      t.type === 'page' && 
      ((t.url && t.url.toLowerCase().includes(lower)) || (t.title && t.title.toLowerCase().includes(lower)))
    );
  }

  async connect(targetOrWsUrl) {
    const wsUrl = typeof targetOrWsUrl === 'string' ? targetOrWsUrl : targetOrWsUrl.webSocketDebuggerUrl;
    if (!wsUrl) throw new Error('Target does not expose a webSocketDebuggerUrl.');

    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(wsUrl);

      this.ws.onopen = () => resolve(this);
      this.ws.onerror = (err) => reject(new Error(`WebSocket connection failed: ${err.message || err}`));
      
      this.ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.id && this.pendingCallbacks.has(data.id)) {
            const { resolve, reject } = this.pendingCallbacks.get(data.id);
            this.pendingCallbacks.delete(data.id);
            if (data.error) {
              reject(new Error(data.error.message || JSON.stringify(data.error)));
            } else {
              resolve(data.result);
            }
          }
        } catch (e) {
          // Ignore non-json or unhandled events
        }
      };

      this.ws.onclose = () => {
        for (const [, { reject }] of this.pendingCallbacks) {
          reject(new Error('CDP WebSocket closed unexpectedly'));
        }
        this.pendingCallbacks.clear();
      };
    });
  }

  send(method, params = {}) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CDP WebSocket is not connected'));
    }

    const id = this.messageId++;
    return new Promise((resolve, reject) => {
      this.pendingCallbacks.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, returnByValue = true) {
    return this.send('Runtime.evaluate', {
      expression,
      returnByValue,
      awaitPromise: true
    });
  }

  async queryObjects(prototypeExpression) {
    const protoRes = await this.evaluate(prototypeExpression, false);
    const objectId = protoRes.result.objectId;
    if (!objectId) throw new Error(`Could not resolve prototype for: ${prototypeExpression}`);

    const queryRes = await this.send('Runtime.queryObjects', { prototypeObjectId: objectId });
    return queryRes.objects.objectId;
  }

  async callFunctionOn(objectId, functionDeclaration, returnByValue = true) {
    return this.send('Runtime.callFunctionOn', {
      objectId,
      functionDeclaration,
      returnByValue,
      awaitPromise: true
    });
  }

  close() {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}

module.exports = { CdpClient };
