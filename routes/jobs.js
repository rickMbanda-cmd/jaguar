
const express = require('express');
const { body, validationResult, query } = require('express-validator');
const Job = require('../models/Job');
const Company = require('../models/Company');
const Application = require('../models/Application');
const auth = require('../middleware/auth');
const employerAuth = require('../middleware/employerAuth');

const router = express.Router();

// Get all jobs with filters and pagination
router.get('/', [
  query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100'),
  query('search').optional().trim(),
  query('location').optional().trim(),
  query('category').optional().trim(),
  query('employmentType').optional().isIn(['full-time', 'part-time', 'contract', 'internship', 'remote']),
  query('experienceLevel').optional().isIn(['entry', 'mid', 'senior', 'executive']),
  query('salaryMin').optional().isNumeric(),
  query('salaryMax').optional().isNumeric(),
  query('remote').optional().isBoolean()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    // Build filter object
    const filter = { status: 'active' };
    
    if (req.query.search) {
      filter.$text = { $search: req.query.search };
    }
    
    if (req.query.location) {
      filter.location = { $regex: req.query.location, $options: 'i' };
    }
    
    if (req.query.category) {
      filter.category = req.query.category;
    }
    
    if (req.query.employmentType) {
      filter.employmentType = req.query.employmentType;
    }
    
    if (req.query.experienceLevel) {
      filter.experienceLevel = req.query.experienceLevel;
    }
    
    if (req.query.salaryMin || req.query.salaryMax) {
      filter['salary.min'] = {};
      if (req.query.salaryMin) filter['salary.min'].$gte = parseInt(req.query.salaryMin);
      if (req.query.salaryMax) filter['salary.max'].$lte = parseInt(req.query.salaryMax);
    }
    
    if (req.query.remote === 'true') {
      filter.isRemote = true;
    }

    // Build sort object
    const sort = {};
    if (req.query.search) {
      sort.score = { $meta: 'textScore' };
    }
    sort.featured = -1;
    sort.urgent = -1;
    sort.createdAt = -1;

    const jobs = await Job.find(filter)
      .populate('company', 'name logo location')
      .sort(sort)
      .skip(skip)
      .limit(limit);

    const total = await Job.countDocuments(filter);

    res.json({
      jobs,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total,
        hasNext: page < Math.ceil(total / limit),
        hasPrev: page > 1
      }
    });
  } catch (error) {
    console.error('Get jobs error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get single job
router.get('/:id', async (req, res) => {
  try {
    const job = await Job.findById(req.params.id)
      .populate('company')
      .populate('employerId', 'firstName lastName email');

    if (!job) {
      return res.status(404).json({ message: 'Job not found' });
    }

    // Increment views count
    job.viewsCount += 1;
    await job.save();

    res.json({ job });
  } catch (error) {
    console.error('Get job error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Create job (employer only)
router.post('/', [auth, employerAuth], [
  body('title').trim().notEmpty().withMessage('Job title is required'),
  body('description').trim().notEmpty().withMessage('Job description is required'),
  body('location').trim().notEmpty().withMessage('Location is required'),
  body('employmentType').isIn(['full-time', 'part-time', 'contract', 'internship', 'remote']).withMessage('Invalid employment type'),
  body('experienceLevel').isIn(['entry', 'mid', 'senior', 'executive']).withMessage('Invalid experience level'),
  body('category').trim().notEmpty().withMessage('Category is required'),
  body('requirements').isArray().withMessage('Requirements must be an array'),
  body('responsibilities').isArray().withMessage('Responsibilities must be an array')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const user = await User.findById(req.user.userId).populate('company');
    if (!user.company) {
      return res.status(400).json({ message: 'You must be associated with a company to post jobs' });
    }

    const jobData = {
      ...req.body,
      company: user.company._id,
      employerId: req.user.userId
    };

    const job = new Job(jobData);
    await job.save();

    // Update company job count
    await Company.findByIdAndUpdate(user.company._id, {
      $inc: { jobsPosted: 1, 'subscription.jobsUsed': 1 }
    });

    const populatedJob = await Job.findById(job._id).populate('company');

    res.status(201).json({
      message: 'Job created successfully',
      job: populatedJob
    });
  } catch (error) {
    console.error('Create job error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update job (employer only)
router.put('/:id', [auth, employerAuth], async (req, res) => {
  try {
    const job = await Job.findOne({ 
      _id: req.params.id, 
      employerId: req.user.userId 
    });

    if (!job) {
      return res.status(404).json({ message: 'Job not found or unauthorized' });
    }

    const allowedUpdates = [
      'title', 'description', 'requirements', 'responsibilities',
      'location', 'employmentType', 'experienceLevel', 'salary',
      'skills', 'benefits', 'category', 'status', 'applicationDeadline'
    ];

    const updates = {};
    allowedUpdates.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    });

    const updatedJob = await Job.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    ).populate('company');

    res.json({
      message: 'Job updated successfully',
      job: updatedJob
    });
  } catch (error) {
    console.error('Update job error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete job (employer only)
router.delete('/:id', [auth, employerAuth], async (req, res) => {
  try {
    const job = await Job.findOne({ 
      _id: req.params.id, 
      employerId: req.user.userId 
    });

    if (!job) {
      return res.status(404).json({ message: 'Job not found or unauthorized' });
    }

    // Delete associated applications
    await Application.deleteMany({ job: job._id });

    // Delete job
    await Job.findByIdAndDelete(req.params.id);

    res.json({ message: 'Job deleted successfully' });
  } catch (error) {
    console.error('Delete job error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;