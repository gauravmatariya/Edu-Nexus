class RequestQueue {
  constructor() {
    this.queue = [];
    this.processing = false;
  }

  async enqueue(request) {
    return new Promise((resolve, reject) => {
      this.queue.push({ request, resolve, reject });
      this.processNext();
    });
  }

  async processNext() {
    if (this.processing || this.queue.length === 0) return;
    this.processing = true;

    const { request, resolve, reject } = this.queue.shift();

    try {
      // Placeholder for actual execution logic
      const result = await Promise.resolve({ status: "success", data: request });
      resolve(result);
    } catch (err) {
      reject(err);
    } finally {
      this.processing = false;
      this.processNext();
    }
  }
}

module.exports = { RequestQueue };
