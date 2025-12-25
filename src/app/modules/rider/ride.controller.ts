import { Response } from "express";
import mongoose from "mongoose";
import { RIDE_STATUS, ROLES } from "../../config/constants";
import { Driver } from "../driver/driver.model";
import { SocketService } from "../socket/socket.service";
import { User } from "../user/user.model";
import { Ride } from "./ride.model";

// Helper: Only one active ride per rider
const ACTIVE_RIDE_STATUSES = [
  "requested",
  "accepted",
  "picked_up",
  "in_transit",
];

// Rider Endpoints
export const requestRide = async (req: any, res: Response) => {
  try {
    const { userId, status } = req.user;
    if (status !== "active")
      return res.status(403).json({ message: "Account is blocked." });

    // Check for existing active ride
    const activeRide = await Ride.findOne({
      rider: userId,
      status: { $in: ACTIVE_RIDE_STATUSES },
    });
    if (activeRide) {
      return res
        .status(400)
        .json({ message: "An active ride is already in progress." });
    }

    // Check if any available drivers exist
    const availableDriver = await Driver.findOne({
      available: true,
      approved: true,
      suspended: false,
    });
    if (!availableDriver) {
      return res
        .status(503)
        .json({ message: "Currently no drivers are available. Please retry shortly." });
    }

    // Create ride request
    const { pickup, destination } = req.body;
    if (!pickup || !destination)
      return res
        .status(400)
        .json({ message: "Both pickup and destination locations are required." });

    const ride = await Ride.create({
      rider: userId,
      pickup,
      destination,
      status: "requested",
      timestamps: { requested: new Date() },
    });

    // Get rider info for notification
    const rider = await User.findById(userId);

    // Emit to all drivers about new ride request
    SocketService.emitToRole("driver", "new_ride_request", {
      rideId: ride._id,
      riderName: rider?.profile.name,
      pickup: ride.pickup,
      destination: ride.destination,
      timestamp: new Date(),
    });

    res.status(201).json({ rideId: ride._id, status: ride.status });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const cancelRide = async (req: any, res: Response) => {
  try {
    const { userId } = req.user;
    const { id } = req.params;
    const ride = await Ride.findById(id);
    if (!ride) return res.status(404).json({ message: "Trip not found." });
    if (String(ride.rider) !== String(userId))
      return res.status(403).json({ message: "Access denied." });

    if (ride.status !== "requested") {
      return res.status(403).json({
        message: "Trip cannot be cancelled once driver has confirmed.",
      });
    }
    ride.status = "canceled";
    ride.timestamps.canceled = new Date();
    await ride.save();
    res.json({ message: "Trip cancelled." });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// export const rideHistory = async (req: any, res: Response) => {
//   try {
//     const { userId } = req.user;
//     const rides = await Ride.find({
//       rider: userId,
//       status: { $in: ["completed", "canceled"] },
//     }).sort({ "timestamps.completed": -1 });
//     res.json({ rides });
//   } catch (err: any) {
//     res.status(500).json({ message: err.message });
//   }
// };

// Combined rideHistory for Rider and Driver

// export const rideHistory = async (req: any, res: Response) => {
//   try {
//     const { userId, role } = req.user;

//     let rides: any[] = [];

//     if (role === "rider") {
//       rides = await Ride.find({
//         rider: userId,
//         status: { $in: ["completed", "canceled"] },
//       }).sort({ "timestamps.completed": -1 });
//     } else if (role === "driver") {
//       const driver = await Driver.findOne({ user: userId }); // 👈 link to user
//       if (driver) {
//         rides = await Ride.find({
//           driver: driver._id,
//           status: { $in: ["completed", "canceled"] },
//         }).sort({ "timestamps.completed": -1 });
//       }
//     } else {
//       return res.status(403).json({ message: "Unauthorized role" });
//     }

//     res.json({ total: rides.length, rides });
//   } catch (err: any) {
//     res.status(500).json({ message: err.message });
//   }
// };

//rides history

export const rideHistory = async (req: any, res: Response) => {
  try {
    const { userId, role } = req.user;

    let rides: any[] = [];

    if (role === "rider") {
      rides = await Ride.find({
        rider: userId,
        status: { $in: ["completed", "canceled"] },
      })
        .populate({
          path: "rider",
          model: "User",
          select: "email profile.name profile.phone profile.address",
        })
        .populate({
          path: "driver",
          model: "Driver",
          populate: {
            path: "user", // Driver is linked to User
            model: "User",
            select: "email profile.name profile.phone profile.address",
          },
        })
        .sort({ "timestamps.completed": -1 });
    } else if (role === "driver") {
      const driver = await Driver.findOne({ user: userId });
      if (driver) {
        rides = await Ride.find({
          driver: driver._id,
          status: { $in: ["completed", "canceled"] },
        })
          .populate({
            path: "rider",
            model: "User",
            select: "email profile.name profile.phone profile.address",
          })
          .populate({
            path: "driver",
            model: "Driver",
            populate: {
              path: "user",
              model: "User",
              select: "email profile.name profile.phone profile.address",
            },
          })
          .sort({ "timestamps.completed": -1 });
      }
    } else {
      return res.status(403).json({ message: "Unauthorized role" });
    }

    res.json({ total: rides.length, rides });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// export const rideHistoryDetail = async (req: any, res: Response) => {
//   try {
//     const { userId, role } = req.user;
//     const { id } = req.params;
//     const ride = await Ride.findById(id)
//       .populate({
//         path: "rider",
//         model: "User",
//         select: "email profile.name profile.phone profile.address",
//       })
//       .populate({
//         path: "driver",
//         model: "Driver",
//         populate: {
//           path: "user",
//           model: "User",
//           select: "email profile.name profile.phone profile.address",
//         },
//       });
//     if (!ride) return res.status(404).json({ message: "Ride not found." });
//     if (
//       role === ROLES.ADMIN ||
//       String(ride.rider) === String(userId) ||
//       String(ride.driver) === String(userId)
//     ) {
//       res.json({ ride });
//     } else {
//       res.status(403).json({ message: "Unauthorized" });
//     }
//   } catch (err: any) {
//     res.status(500).json({ message: err.message });
//   }
// };

// export const currentRide = async (req: any, res: Response) => {
//   try {
//     const { userId, role } = req.user;
//     let ride;
//     if (role === ROLES.RIDER) {
//       ride = await Ride.findOne({
//         rider: userId,
//         status: { $in: ACTIVE_RIDE_STATUSES },
//       });
//     } else if (role === ROLES.DRIVER) {
//       ride = await Ride.findOne({
//         driver: userId,
//         status: { $in: ACTIVE_RIDE_STATUSES },
//       });
//     }
//     if (!ride)
//       return res.status(404).json({ message: "No active ride found." });
//     res.json({ ride });
//   } catch (err: any) {
//     res.status(500).json({ message: err.message });
//   }
// };

// Current Ride
export const currentRide = async (req: any, res: Response) => {
  try {
    const { userId, role } = req.user;
    // console.log("User ID:", userId, "Role:", role);

    let ride;

    if (role === ROLES.RIDER) {
      ride = await Ride.findOne({
        rider: userId, // riders are stored by userId
        status: { $in: ACTIVE_RIDE_STATUSES },
      });
    } else if (role === ROLES.DRIVER) {
      // 1. Find driver record by userId
      const driver = await Driver.findOne({ user: userId });
      if (!driver) {
        return res.status(404).json({ message: "Driver profile not found." });
      }

      // 2. Use driver._id in Ride query
      ride = await Ride.findOne({
        driver: driver._id,
        status: { $in: ACTIVE_RIDE_STATUSES },
      });
    }

    // console.log("Ride found:", ride);
    if (!ride) {
      return res.status(404).json({ message: "Currently no active trip found." });
    }

    res.json({ ride });
  } catch (err: any) {
    console.error("Error in currentRide:", err);
    res.status(500).json({ message: err.message });
  }
};

export const viewRide = async (req: any, res: Response) => {
  try {
    const { userId, role } = req.user;
    const { id } = req.params;
    const ride = await Ride.findById(id)
      .populate({
        path: "rider",
        model: "User",
        select: "email profile.name profile.phone profile.address",
      })
      .populate({
        path: "driver",
        model: "Driver",
        populate: {
          path: "user",
          model: "User",
          select: "email profile.name profile.phone profile.address",
        },
      })
      .lean();
    if (!ride) return res.status(404).json({ message: "Ride not found." });

    //   // Normalize rider id whether populated or not
    //   const riderId =
    //     typeof ride.rider === "string" ? ride.rider : (ride.rider as any)?._id;
    //   // Normalize driver user id (driver may be populated or an id)
    //   const driverUserId =
    //     ride.driver && typeof ride.driver === "string"
    //       ? undefined
    //       : (ride.driver as any)?.user;

    //   if (
    //     role === ROLES.ADMIN ||
    //     String(riderId) === String(userId) ||
    //     (driverUserId && String(driverUserId) === String(userId))
    //   ) {
    //     res.json({ ride });
    //   } else {
    //     res.status(403).json({ message: "Unauthorized" });
    //   }
    // }
    if (role === ROLES.ADMIN) {
      res.json({ ride });
      return;
    }

    // Normalize rider id
    const riderId =
      typeof ride.rider === "string" ? ride.rider : (ride.rider as any)?._id;

    // Normalize driver id
    const rideDriverId =
      ride.driver && typeof ride.driver === "string"
        ? ride.driver
        : (ride.driver as any)?._id;

    // Fetch driver for this user
    const driver = await Driver.findOne({ user: userId });

    if (
      String(riderId) === String(userId) ||
      (driver && String(rideDriverId) === String(driver._id))
    ) {
      res.json({ ride });
    } else {
      res.status(403).json({ message: "Unauthorized" });
    }
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// Driver Endpoints
export const acceptRide = async (req: any, res: Response) => {
  try {
    const { userId } = req.user;
    const driver = await Driver.findOne({ user: userId });

    if (!driver || driver.suspended)
      return res
        .status(403)
        .json({ message: "Driver profile not found or account suspended." });
    if (!driver.approved)
      return res.status(403).json({ message: "Driver approval pending from admin." });
    if (!driver.available)
      return res
        .status(403)
        .json({ message: "Please set availability status to online before accepting trips." });

    // Only one active ride per driver
    const activeRide = await Ride.findOne({
      driver: driver._id,
      status: { $in: ACTIVE_RIDE_STATUSES },
    });
    if (activeRide)
      return res
        .status(400)
        .json({ message: "Cannot accept - you currently have an active trip." });

    const { id } = req.params;
    // Find ride and lock it for update (simulate with findOneAndUpdate)
    const ride = await Ride.findOneAndUpdate(
      { _id: id, status: "requested", driver: null },
      {
        $set: {
          driver: driver._id,
          status: "accepted",
          "timestamps.accepted": new Date(),
        },
      },
      { new: true }
    );
    if (!ride)
      return res
        .status(400)
        .json({ message: "Trip already assigned or no longer available." });

    // Mark driver as unavailable until ride completes
    driver.available = false;
    await driver.save();

    // Get driver and rider info
    const driverUser = await User.findById(userId);
    const riderUser = await User.findById(ride.rider);

    // Emit to rider about ride acceptance
    SocketService.emitToUser(ride.rider.toString(), "ride_accepted", {
      rideId: ride._id,
      driverName: driverUser?.profile.name,
      driverPhone: driverUser?.profile.phone,
      status: "accepted",
      timestamp: new Date(),
    });

    // Emit to all drivers that this ride is no longer available
    SocketService.emitToRole("driver", "ride_taken", {
      rideId: ride._id,
    });

    res.json({ message: "Trip accepted.", ride });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const rejectRide = async (req: any, res: Response) => {
  try {
    const { userId } = req.user;
    const driver = await Driver.findOne({ user: userId });
    if (!driver) return res.status(403).json({ message: "Driver not found." });

    const { id } = req.params;
    const ride = await Ride.findById(id);
    if (!ride) return res.status(404).json({ message: "Ride not found." });

    if (
      ride.status !== "accepted" ||
      String(ride.driver) !== String(driver._id)
    ) {
      return res.status(400).json({ message: "Cannot reject this ride." });
    }

    // Set ride status back to requested, remove driver
    ride.status = "requested";
    ride.driver = undefined;
    ride.timestamps.accepted = undefined;
    await ride.save();

    // Driver can go available again
    driver.available = true;
    await driver.save();

    res.json({ message: "Ride rejected and available for other drivers." });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const updateRideStatus = async (req: any, res: Response) => {
  try {
    // const { userId, role } = req.user;
    // const { id } = req.params;
    // const { status } = req.body;
    // const ride = await Ride.findById(id);
    // if (!ride) return res.status(404).json({ message: "Ride not found." });

    // // Only driver assigned to this ride or admin can update
    // if (
    //   role !== ROLES.ADMIN &&
    //   (!ride.driver || String(ride.driver) !== String(userId))
    // ) {
    //   return res.status(403).json({ message: "Unauthorized." });
    // }

    const { userId, role } = req.user;
    const { id } = req.params;
    const { status } = req.body;
    const ride = await Ride.findById(id);
    if (!ride) return res.status(404).json({ message: "Ride not found." });

    if (role === ROLES.DRIVER) {
      const driver = await Driver.findOne({ user: userId });
      if (
        !driver ||
        !ride.driver ||
        String(ride.driver) !== String(driver._id)
      ) {
        return res.status(403).json({ message: "Unauthorized." });
      }
    } else if (role !== ROLES.ADMIN) {
      return res.status(403).json({ message: "Unauthorized." });
    }
    // Allowed transitions
    const allowedTransitions: Record<string, string[]> = {
      accepted: ["picked_up"],
      picked_up: ["in_transit"],
      in_transit: ["completed"],
    };

    if (role !== ROLES.ADMIN) {
      if (!allowedTransitions[ride.status]?.includes(status)) {
        return res.status(403).json({ message: "Invalid status transition." });
      }
    }

    ride.status = status;
    ride.timestamps[status as keyof typeof ride.timestamps] = new Date();

    // If completed, calculate fare and set driver available again
    if (status === "completed") {
      // Dummy fare logic (can be improved)
      ride.fare = ride.fare || Math.floor(Math.random() * 100) + 50;
      const driver = await Driver.findById(ride.driver);
      if (driver) {
        driver.available = true;
        driver.earnings += ride.fare;
        await driver.save();
      }
    }

    await ride.save();

    // Emit status update to rider
    SocketService.emitToUser(ride.rider.toString(), "ride_status_updated", {
      rideId: ride._id,
      status: ride.status,
      timestamp: new Date(),
    });

    res.json({ message: "Ride status updated.", ride });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const driverCurrentRide = async (req: any, res: Response) => {
  try {
    const { userId } = req.user;
    const driver = await Driver.findOne({ user: userId });
    if (!driver) return res.status(403).json({ message: "Driver not found." });

    const ride = await Ride.findOne({
      driver: driver._id,
      status: { $in: ACTIVE_RIDE_STATUSES },
    });
    if (!ride)
      return res.status(404).json({ message: "No active ride found." });
    res.json({ ride });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const driverHistory = async (req: any, res: Response) => {
  try {
    const { userId } = req.user;
    const driver = await Driver.findOne({ user: userId });
    if (!driver) return res.status(403).json({ message: "Driver not found." });

    const rides = await Ride.find({
      driver: driver._id,
      status: "completed",
    }).sort({ "timestamps.completed": -1 });
    res.json({ rides });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

// Admin Endpoints
export const adminListRides = async (req: any, res: Response) => {
  try {
    // Filters: status, date, user, driver, pagination
    const filter: any = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.rider)
      filter.rider = new mongoose.Types.ObjectId(req.query.rider);
    if (req.query.driver)
      filter.driver = new mongoose.Types.ObjectId(req.query.driver);

    // Date filter
    if (req.query.start || req.query.end) {
      filter["timestamps.requested"] = {};
      if (req.query.start)
        filter["timestamps.requested"].$gte = new Date(req.query.start);
      if (req.query.end)
        filter["timestamps.requested"].$lte = new Date(req.query.end);
    }

    // Pagination
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const rides = await Ride.find(filter)
      .skip((page - 1) * limit)
      .limit(limit)
      .sort({ "timestamps.requested": -1 });

    res.json({ rides, page, limit });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const adminViewRide = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const ride = await Ride.findById(id);
    if (!ride) return res.status(404).json({ message: "Ride not found." });
    res.json({ ride });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const adminUpdateStatus = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const ride = await Ride.findById(id);
    if (!ride) return res.status(404).json({ message: "Ride not found." });

    // Admin can forcibly update status (log timestamp)
    if (!RIDE_STATUS.includes(status)) {
      return res.status(400).json({ message: "Invalid status." });
    }
    ride.status = status;
    ride.timestamps[status as keyof typeof ride.timestamps] = new Date();

    if (status === "completed") {
      ride.fare = ride.fare || Math.floor(Math.random() * 100) + 50;
      const driver = await Driver.findById(ride.driver);
      if (driver) {
        driver.available = true;
        driver.earnings += ride.fare;
        await driver.save();
      }
    }
    await ride.save();
    res.json({ message: "Ride status updated by admin.", ride });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const adminDeleteRide = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const ride = await Ride.findById(id);
    if (!ride) return res.status(404).json({ message: "Ride not found." });
    if (ride.status !== "requested")
      return res
        .status(403)
        .json({ message: "Only unaccepted ride requests can be deleted." });

    await Ride.deleteOne({ _id: id });
    res.json({ message: "Ride deleted." });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};

export const rideHistoryDetail = async (req: any, res: Response) => {
  try {
    const { userId, role } = req.user;
    const { rideId } = req.params;

    const ride = await Ride.findById(rideId)
      .populate({
        path: "rider",
        model: "User",
        select: "email profile.name profile.phone profile.address",
      })
      .populate({
        path: "driver",
        model: "Driver",
        populate: {
          path: "user",
          model: "User",
          select: "email profile.name profile.phone profile.address",
        },
      });

    if (!ride) {
      return res.status(404).json({ message: "Ride not found." });
    }

    // Check authorization
    let authorized = false;
    if (role === ROLES.ADMIN) {
      authorized = true;
    } else if (role === ROLES.RIDER) {
      // ride.rider can be a populated object or a plain string id
      const riderId =
        typeof ride.rider === "string" ? ride.rider : (ride.rider as any)?._id;
      if (String(riderId) === String(userId)) {
        authorized = true;
      }
    } else if (role === ROLES.DRIVER) {
      const driver = await Driver.findOne({ user: userId });
      // ride.driver can be populated (object) or a plain id — normalize both
      const rideDriverId =
        ride.driver && typeof ride.driver === "string"
          ? ride.driver
          : (ride.driver as any)?._id;
      if (
        driver &&
        ride.driver &&
        String(rideDriverId) === String(driver._id)
      ) {
        authorized = true;
      }
    }

    if (!authorized) {
      return res.status(403).json({ message: "Unauthorized" });
    }

    res.json({ ride });
  } catch (err: any) {
    res.status(500).json({ message: err.message });
  }
};
