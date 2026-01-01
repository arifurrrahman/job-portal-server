const express = require('express')
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb')
const cors = require('cors')
require('dotenv').config()

const app = express()
const port = process.env.PORT || 5000

app.use(cors())
app.use(express.json())

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.2qp5c.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`

const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
})

async function run() {
  try {
    // await client.connect()

    const db = client.db('job_portal')
    const users = db.collection('users')
    const jobCollection = db.collection('jobs')
    const jobApplication = db.collection('job_application')
    const notifications = db.collection('notifications')

//Users
    app.post('/users', async (req, res) => {
      const user = req.body
      const existingUser = await users.findOne({ uid: user.uid })
      if (existingUser) return res.send({ message: 'User already exists' })
      const result = await users.insertOne(user)
      res.send(result)
    })

    app.get('/users/:uid', async (req, res) => {
      const uid = req.params.uid
      const result = await users.findOne({ uid })
      res.send(result)
    })

//Jobs
    app.get('/jobs', async (req, res) => {
      const result = await jobCollection.find().toArray()
      res.send(result)
    })

    app.get('/jobs/:id', async (req, res) => {
      const id = req.params.id
      const result = await jobCollection.findOne({ _id: new ObjectId(id) })
      res.send(result)
    })

    app.post('/jobs', async (req, res) => {
      const job = req.body
      const result = await jobCollection.insertOne({
        ...job,
        status: 'active',
        createdAt: new Date()
      })
      res.send(result)
    })

    app.get('/my-jobs/:email', async (req, res) => {
      const email = req.params.email
      const result = await jobCollection.find({ hr_email: email }).toArray()
      res.send(result)
    })

    app.delete('/jobs/:id', async (req, res) => {
      const id = req.params.id
      const jobResult = await jobCollection.deleteOne({ _id: new ObjectId(id) })
      const applicationResult = await jobApplication.deleteMany({ id })
      res.send({
        deletedJob: jobResult.deletedCount,
        deletedApplications: applicationResult.deletedCount
      })
    })

//Jobs with details
    app.get('/jobs-with-stats', async (req, res) => {
      const jobs = await jobCollection.find().toArray()
      const jobIds = jobs.map(job => job._id.toString())

      const applications = await jobApplication.aggregate([
        { $match: { id: { $in: jobIds } } },
        { $group: { _id: '$id', count: { $sum: 1 } } }
      ]).toArray()

      const applicationMap = {}
      applications.forEach(app => {
        applicationMap[app._id] = app.count
      })

      const jobsWithStats = jobs.map(job => ({
        ...job,
        applicationCount: applicationMap[job._id.toString()] || 0
      }))

      res.send(jobsWithStats)
    })

//Job application
    app.post('/job-application', async (req, res) => {
      const application = {
        ...req.body,
        status: 'applied',
        createdAt: new Date()
      }

      const result = await jobApplication.insertOne(application)

      const job = await jobCollection.findOne({
        _id: new ObjectId(application.id)
      })

      if (job?.hr_email) {
        await notifications.insertOne({
          userEmail: job.hr_email,
          message: `New application from ${application.applicant_email}`,
          isRead: false,
          createdAt: new Date()
        })
      }

      res.send(result)
    })

//Delete a single job application
    app.delete('/job-application/:id', async (req, res) => {
      const id = req.params.id
      const result = await jobApplication.deleteOne({ _id: new ObjectId(id) })
      if (result.deletedCount === 1) {
        res.send({ message: 'Application deleted successfully' })
      } else {
        res.status(404).send({ message: 'Application not found' })
      }
    })

//Call for interview and send notification with job title & company
    app.patch('/job-application/interview/:id', async (req, res) => {
      const id = req.params.id

      const result = await jobApplication.updateOne(
        { _id: new ObjectId(id) },
        { $set: { status: 'interview' } }
      )

      if (result.matchedCount === 1) {
        const application = await jobApplication.findOne({ _id: new ObjectId(id) })

        if (application?.applicant_email) {
          const job = await jobCollection.findOne({ _id: new ObjectId(application.id) })

          const jobTitle = job?.title || 'your job'
          const company = job?.company || ''

          await notifications.insertOne({
            userEmail: application.applicant_email,
            message: `You have been selected for an interview for "${jobTitle}" at "${company}"`,
            isRead: false,
            createdAt: new Date()
          })
        }

        res.send({ message: 'Applicant marked for interview and notified' })
      } else {
        res.status(404).send({ message: 'Application not found' })
      }
    })

//GET all applications of a user
    app.get('/job-application/:email', async (req, res) => {
      const email = req.params.email
      const result = await jobApplication.find({ applicant_email: email }).toArray()
      res.send(result)
    })

//Employer responses page
    app.get('/responses/:email', async (req, res) => {
      const email = req.params.email

      const jobs = await jobCollection.find({ hr_email: email }).toArray()
      const jobIds = jobs.map(job => job._id.toString())

      const applications = await jobApplication.find({ id: { $in: jobIds } }).toArray()

      res.send({ jobs, applications })
    })

//Notifications
    app.get('/notifications/:email', async (req, res) => {
      const email = req.params.email
      const result = await notifications.find({ userEmail: email }).sort({ createdAt: -1 }).toArray()
      res.send(result)
    })

    app.patch('/notifications/read/:email', async (req, res) => {
      const email = req.params.email
      await notifications.updateMany({ userEmail: email }, { $set: { isRead: true } })
      res.send({ message: 'Notifications marked as read' })
    })

  } finally {}
}

run().catch(console.dir)

app.get('/', (req, res) => {
  res.send('Server is running')
})

app.listen(port, () => {
  console.log(`Server is running on port: ${port}`)
})
