import { Db, GridFSBucket, MongoClient, ObjectId } from "mongodb";

type MongoGlobal = typeof globalThis & {
  __skillTrackMongoClient?: Promise<MongoClient>;
};

const globalForMongo = globalThis as MongoGlobal;

/**
 * One shared MongoDB Atlas connection for every server-side feature.
 * Keep the connection cached across Next.js requests and development reloads.
 */
export async function getMongoClient(): Promise<MongoClient> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is not configured");

  if (!globalForMongo.__skillTrackMongoClient) {
    const client = new MongoClient(uri, {
      maxPoolSize: 20,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 10000,
      retryWrites: true,
    });
    globalForMongo.__skillTrackMongoClient = client.connect().catch((error) => {
      globalForMongo.__skillTrackMongoClient = undefined;
      throw error;
    });
  }

  return globalForMongo.__skillTrackMongoClient;
}

export async function getMongoDb(): Promise<Db> {
  const client = await getMongoClient();
  return client.db(process.env.MONGODB_DATABASE || "study_engine");
}

export async function getMongoGridFS(bucketName: string): Promise<GridFSBucket> {
  return new GridFSBucket(await getMongoDb(), { bucketName });
}

export { ObjectId };
