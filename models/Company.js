
const mongoose = require('mongoose');

const companySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  description: String,
  industry: {
    type: String,
    required: true
  },
  size: {
    type: String,
    enum: ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'],
    required: true
  },
  founded: Number,
  website: String,
  location: {
    headquarters: String,
    offices: [String]
  },
  logo: {
    url: String,
    publicId: String
  },
  banner: {
    url: String,
    publicId: String
  },
  socialLinks: {
    linkedin: String,
    twitter: String,
    facebook: String,
    instagram: String
  },
  benefits: [String],
  culture: String,
  techStack: [String],
  employees: [{
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User'
    },
    role: {
      type: String,
      enum: ['admin', 'recruiter', 'hiring_manager'],
      default: 'recruiter'
    },
    joinedAt: {
      type: Date,
      default: Date.now
    }
  }],
  subscription: {
    plan: {
      type: String,
      enum: ['free', 'basic', 'premium', 'enterprise'],
      default: 'free'
    },
    jobsLimit: {
      type: Number,
      default: 3
    },
    jobsUsed: {
      type: Number,
      default: 0
    },
    expiresAt: Date
  },
  isVerified: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true
  },
  rating: {
    average: {
      type: Number,
      default: 0
    },
    count: {
      type: Number,
      default: 0
    }
  },
  jobsPosted: {
    type: Number,
    default: 0
  }
}, {
  timestamps: true
});

// Index for search
companySchema.index({ 
  name: 'text', 
  description: 'text', 
  industry: 'text' 
});

module.exports = mongoose.model('Company', companySchema);