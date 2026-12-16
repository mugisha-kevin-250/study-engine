import { MongoClient, GridFSBucket, ObjectId } from "mongodb";

const globalForMongo = globalThis as typeof globalThis & { practicalMongo?: Promise<MongoClient> };
async function mongoClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");
  if (!globalForMongo.practicalMongo) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 15000,
      connectTimeoutMS: 15000,
      socketTimeoutMS: 30000,
      retryWrites: true,
    });
    const connection = client.connect();
    // Do not cache a rejected connection promise forever. Render instances can
    // recover after a transient Atlas/TLS/network failure without a redeploy.
    globalForMongo.practicalMongo = connection.catch(async (error) => {
      globalForMongo.practicalMongo = undefined;
      await client.close().catch(() => undefined);
      throw error;
    });
  }
  return globalForMongo.practicalMongo;
}
export async function practicalDb() {
  const client = await mongoClient();
  return client.db(process.env.MONGODB_DATABASE || "study_engine");
}
export async function recordingsBucket() {
  return new GridFSBucket(await practicalDb(), { bucketName: "practical_recordings" });
}
export { ObjectId };
