
const express = require('express');
const { body, validationResult } = require('express-validator');
const Application = require('../models/Application');
const Job = require('../models/Job');
const User = require('../models/User');
const auth = require('../middleware/auth');

const router = express.Router();

// Apply for a job (candidates only)
router.post('/', [auth], [
  body('jobId').isMongoId().withMessage('Valid job ID is required'),
  body('coverLetter').optional().trim()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    // Check if user is a candidate
    const user = await User.findById(req.user.userId);
    if (user.role !== 'candidate') {
      return res.status(403).json({ message: 'Only candidates can apply for jobs' });
    }

    const { jobId, coverLetter, answers } = req.body;

    // Check if job exists and is active
    const job = await Job.findOne({ _id: jobId, status: 'active' });
    if (!job) {
      return res.status(404).json({ message: 'Job not found or not accepting applications' });
    }

    // Check if user already applied
    const existingApplication = await Application.findOne({
      job: jobId,
      candidate: req.user.userId
    });
    
    if (existingApplication) {
      return res.status(400).json({ message: 'You have already applied for this job' });
    }

    // Create application
    const application = new Application({
      job: jobId,
      candidate: req.user.userId,
      employer: job.employerId,
      coverLetter,
      answers,
      timeline: [{
        status: 'submitted',
        date: new Date(),
        note: 'Application submitted'
      }]
    });

    await application.save();

    // Update job applications count
    await Job.findByIdAndUpdate(jobId, {
      $inc: { applicationsCount: 1 }
    });

    const populatedApplication = await Application.findById(application._id)
      .populate('job', 'title company location salary')
      .populate('candidate', 'firstName lastName email profile');

    res.status(201).json({
      message: 'Application submitted successfully',
      application: populatedApplication
    });
  } catch (error) {
    console.error('Apply job error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get user's applications (candidates)
router.get('/my-applications', auth, async (req, res) => {
  try {
    if (req.user.role !== 'candidate') {
      return res.status(403).json({ message: 'Only candidates can view their applications' });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const filter = { candidate: req.user.userId };
    if (req.query.status) {
      filter.status = req.query.status;
    }

    const applications = await Application.find(filter)
      .populate('job', 'title location salary employmentType')
      .populate({
        path: 'job',
        populate: {
          path: 'company',
          select: 'name logo'
        }
      })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Application.countDocuments(filter);

    res.json({
      applications,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get applications error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get applications for employer's jobs
router.get('/received', auth, async (req, res) => {
  try {
    if (req.user.role !== 'employer' && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Only employers can view received applications' });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 10;
    const skip = (page - 1) * limit;

    const filter = { employer: req.user.userId };
    if (req.query.status) {
      filter.status = req.query.status;
    }
    if (req.query.jobId) {
      filter.job = req.query.jobId;
    }

    const applications = await Application.find(filter)
      .populate('candidate', 'firstName lastName email profile')
      .populate('job', 'title location')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Application.countDocuments(filter);

    res.json({
      applications,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get received applications error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update application status (employers only)
router.put('/:id/status', auth, [
  body('status').isIn([
    'under_review', 'shortlisted', 'interview_scheduled',
    'interview_completed', 'offer_extended', 'offer_accepted',
    'offer_declined', 'rejected'
  ]).withMessage('Invalid status')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const application = await Application.findOne({
      _id: req.params.id,
      employer: req.user.userId
    });

    if (!application) {
      return res.status(404).json({ message: 'Application not found or unauthorized' });
    }

    const { status, note } = req.body;

    application.status = status;
    application.timeline.push({
      status,
      date: new Date(),
      note: note || `Status changed to ${status}`
    });

    await application.save();

    const updatedApplication = await Application.findById(application._id)
      .populate('candidate', 'firstName lastName email')
      .populate('job', 'title');

    res.json({
      message: 'Application status updated successfully',
      application: updatedApplication
    });
  } catch (error) {
    console.error('Update application status error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get single application details
router.get('/:id', auth, async (req, res) => {
  try {
    const application = await Application.findById(req.params.id)
      .populate('candidate', 'firstName lastName email profile')
      .populate('job')
      .populate({
        path: 'job',
        populate: {
          path: 'company',
          select: 'name logo location'
        }
      });

    if (!application) {
      return res.status(404).json({ message: 'Application not found' });
    }

    // Check authorization
    if (req.user.role === 'candidate' && application.candidate._id.toString() !== req.user.userId) {
      return res.status(403).json({ message: 'Unauthorized' });
    }
    
    if (req.user.role === 'employer' && application.employer.toString() !== req.user.userId) {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    res.json({ application });
  } catch (error) {
    console.error('Get application error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Withdraw application (candidates only)
router.put('/:id/withdraw', auth, async (req, res) => {
  try {
    const application = await Application.findOne({
      _id: req.params.id,
      candidate: req.user.userId
    });

    if (!application) {
      return res.status(404).json({ message: 'Application not found or unauthorized' });
    }

    if (['withdrawn', 'offer_accepted', 'rejected'].includes(application.status)) {
      return res.status(400).json({ message: 'Cannot withdraw this application' });
    }

    application.status = 'withdrawn';
    application.timeline.push({
      status: 'withdrawn',
      date: new Date(),
      note: 'Application withdrawn by candidate'
    });

    await application.save();

    res.json({
      message: 'Application withdrawn successfully',
      application
    });
  } catch (error) {
    console.error('Withdraw application error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;