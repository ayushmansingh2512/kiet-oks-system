import 'dotenv/config'
import express from 'express'
import { connectDB } from './config/db.js'
import mongoose from 'mongoose'

const app = express()
app.use(express.json()) // changes Json -> javascript

const PORT = process.env.PORT || 5000
const mongoUri = process.env.MONGO_URI
const jwtSecret = process.env.JWT_SECRET
const googleClientId = process.env.GOOGLE_CLIENT_SECRET

if (!mongoUri || !jwtSecret || !googleClientId) {
  console.error('Missing required environment variables in .env')
  process.exit(1)
}

app.get('/api/health', (req, res) => {
  const isDbConnected = mongooseReady();

  if (!isDbConnected) {
    return res.status(503).json({
      status: 'degraded',
      dbConnected: false,
      uptime:process.uptime()
    })
  }

  return res.status(200).json({
    status: 'ok',
    dbConnected: 'true',
    uptime:process.uptime()
  })
})

function mongooseReady() {
  return Boolean(globalThis.__mongooseConnected)
}

app.post('/api/v1/notes', (req, res) => {
  const { title, done = false } = req.body ?? {}
  if (typeof title !== 'string') {
    return res.status(400).json({error: 'Invalid json'})
  }
  res.set('Content-type', 'application/json') // header first
  res.status(201)                             // status sucess post created
  res.json({ id: 42, title , done})
})

async function startServer() {

  await connectDB(mongoUri)
  globalThis.__mongooseConnected = true
  const server = app.listen(PORT, () => {
    console.log('Server is running on http://localhost:5000')
  })

  server.on('error', (err) => {
    console.error('failed to start server :' ,err.message)
  })
}

startServer()
