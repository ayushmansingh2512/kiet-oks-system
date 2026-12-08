import mongoose from "mongoose"

export async function connectDB(mongoUri) {
  if (!mongoUri) {
    console.error('MONGO_URI is missing. Cannot connect to Mongo DB')
  }
  try {
    await mongoose.connect(mongoUri)
    console.log(`MongoDB cnnected : ${mongoose.connection.host} (${mongoose.connection.name})`)
  }
  catch(err){
    console.error('Mongoose connection failed',err.message)
    process.exit(1)
  }
}
