class MongoRepository {
  constructor() {
    this.revision = null;
  }
  async request(method = "GET", collection) {
    const response = await fetch("/api/collection", {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Commonplace-Client": "1",
      },
      ...(method === "GET"
        ? {}
        : { body: JSON.stringify({ collection, revision: this.revision }) }),
    });
    if (!response.headers.get("content-type")?.includes("application/json"))
      throw Error("Start this version with npm start, not Live Server.");
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Could not reach MongoDB.");
    const validated = CommonplaceData.validate(data.collection);
    this.revision = data.revision;
    return validated;
  }
  load() {
    return this.request();
  }
  save(collection) {
    return this.request("PUT", CommonplaceData.validate(collection));
  }
}
