import express from 'express'
import helmet from 'helmet'


export function createApp(){
    const app = express()
    app.use(express.json({ limit: '5mb'}))
    app.use(express.urlencoded({ extended: true}))
    app.use(helmet())

    return app
}