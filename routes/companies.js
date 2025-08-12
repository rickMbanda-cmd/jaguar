
const express = require('express');
const { body, validationResult } = require('express-validator');
const Company = require('../models/Company');
const Job = require('../models/Job');
const auth = require('../middleware/auth');
const employerAuth = require('../middleware/employerAuth');

const router = express.Router();

// Get all companies with pagination
router.get('/', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const skip = (page - 1) * limit;

    const filter = { isActive: true };
    
    if (req.query.search) {
      filter.$text = { $search: req.query.search };
    }
    
    if (req.query.industry) {
      filter.industry = req.query.industry;
    }

    const companies = await Company.find(filter)
      .select('name description industry size location logo rating jobsPosted')
      .sort({ isVerified: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Company.countDocuments(filter);

    res.json({
      companies,
      pagination: {
        current: page,
        pages: Math.ceil(total / limit),
        total
      }
    });
  } catch (error) {
    console.error('Get companies error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get single company
router.get('/:id', async (req, res) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (!company || !company.isActive) {
      return res.status(404).json({ message: 'Company not found' });
    }

    // Get company's active jobs
    const jobs = await Job.find({ 
      company: company._id, 
      status: 'active' 
    })
    .select('title location employmentType experienceLevel salary createdAt')
    .sort({ createdAt: -1 })
    .limit(10);

    res.json({ 
      company,
      jobs
    });
  } catch (error) {
    console.error('Get company error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Update company profile (employers only)
router.put('/:id', [auth, employerAuth], [
  body('name').optional().trim().notEmpty().withMessage('Company name cannot be empty'),
  body('description').optional().trim(),
  body('industry').optional().trim().notEmpty().withMessage('Industry cannot be empty'),
  body('size').optional().isIn(['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+']),
  body('website').optional().isURL().withMessage('Invalid website URL'),
  body('benefits').optional().isArray().withMessage('Benefits must be an array'),
  body('techStack').optional().isArray().withMessage('Tech stack must be an array')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const company = await Company.findById(req.params.id);
    
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    // Check if user is authorized to update this company
    const user = await User.findById(req.user.userId);
    if (user.company.toString() !== company._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Unauthorized to update this company' });
    }

    const allowedUpdates = [
      'name', 'description', 'industry', 'size', 'founded',
      'website', 'location', 'benefits', 'culture', 'techStack',
      'socialLinks'
    ];

    const updates = {};
    allowedUpdates.forEach(field => {
      if (req.body[field] !== undefined) {
        updates[field] = req.body[field];
      }
    });

    const updatedCompany = await Company.findByIdAndUpdate(
      req.params.id,
      updates,
      { new: true, runValidators: true }
    );

    res.json({
      message: 'Company profile updated successfully',
      company: updatedCompany
    });
  } catch (error) {
    console.error('Update company error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

// Get company statistics (for employers)
router.get('/:id/stats', [auth, employerAuth], async (req, res) => {
  try {
    const company = await Company.findById(req.params.id);
    
    if (!company) {
      return res.status(404).json({ message: 'Company not found' });
    }

    // Check authorization
    const user = await User.findById(req.user.userId);
    if (user.company.toString() !== company._id.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Unauthorized' });
    }

    // Get job statistics
    const jobStats = await Job.aggregate([
      { $match: { company: company._id } },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalViews: { $sum: '$viewsCount' },
          totalApplications: { $sum: '$applicationsCount' }
        }
      }
    ]);

    const totalJobs = await Job.countDocuments({ company: company._id });
    const totalApplications = await Application.countDocuments({ 
      job: { $in: await Job.find({ company: company._id }).distinct('_id') }
    });

    res.json({
      totalJobs,
      totalApplications,
      jobStats,
      subscription: company.subscription
    });
  } catch (error) {
    console.error('Get company stats error:', error);
    res.status(500).json({ message: 'Server error' });
  }
});

module.exports = router;